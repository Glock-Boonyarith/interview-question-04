package main

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/http"
	"net/mail"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	dateLayout     = "02/01/2006"
	maxProfileSize = 5 << 20
	maxRequestSize = 8 << 20
)

var phonePattern = regexp.MustCompile(`^\+?[0-9][0-9\s().-]{7,19}$`)

type User struct {
	ID            int64  `json:"id"`
	FirstName     string `json:"firstName"`
	LastName      string `json:"lastName"`
	Email         string `json:"email"`
	Phone         string `json:"phone"`
	BirthDate     string `json:"birthDate"`
	Occupation    string `json:"occupation"`
	Sex           string `json:"sex"`
	ProfileBase64 string `json:"profile"`
	CreatedAt     string `json:"createdAt"`
}

type CreateUserRequest struct {
	FirstName  string `json:"firstName"`
	LastName   string `json:"lastName"`
	Email      string `json:"email"`
	Phone      string `json:"phone"`
	BirthDate  string `json:"birthDate"`
	Occupation string `json:"occupation"`
	Sex        string `json:"sex"`
	Profile    string `json:"profile"`
}

type Occupation struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type UserRepository struct {
	mu       sync.RWMutex
	filePath string
	users    []User
	nextID   int64
}

func NewUserRepository(filePath string) (*UserRepository, error) {
	repository := &UserRepository{filePath: filePath, nextID: 1}
	if err := repository.load(); err != nil {
		return nil, err
	}
	return repository, nil
}

func (repository *UserRepository) load() error {
	contents, err := os.ReadFile(repository.filePath)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("read users: %w", err)
	}
	if len(contents) == 0 {
		return nil
	}
	if err := json.Unmarshal(contents, &repository.users); err != nil {
		return fmt.Errorf("decode users: %w", err)
	}
	for _, user := range repository.users {
		if user.ID >= repository.nextID {
			repository.nextID = user.ID + 1
		}
	}
	return nil
}

func (repository *UserRepository) List() []User {
	repository.mu.RLock()
	defer repository.mu.RUnlock()
	users := append([]User(nil), repository.users...)
	sort.Slice(users, func(i, j int) bool { return users[i].ID > users[j].ID })
	return users
}

func (repository *UserRepository) Create(request CreateUserRequest) (User, error) {
	repository.mu.Lock()
	defer repository.mu.Unlock()

	user := User{
		ID:            repository.nextID,
		FirstName:     request.FirstName,
		LastName:      request.LastName,
		Email:         request.Email,
		Phone:         request.Phone,
		BirthDate:     request.BirthDate,
		Occupation:    request.Occupation,
		Sex:           request.Sex,
		ProfileBase64: request.Profile,
		CreatedAt:     time.Now().UTC().Format(time.RFC3339),
	}
	repository.nextID++
	repository.users = append(repository.users, user)
	if err := repository.persist(); err != nil {
		repository.users = repository.users[:len(repository.users)-1]
		repository.nextID--
		return User{}, err
	}
	return user, nil
}

func (repository *UserRepository) persist() error {
	contents, err := json.MarshalIndent(repository.users, "", "  ")
	if err != nil {
		return fmt.Errorf("encode users: %w", err)
	}
	if err := os.MkdirAll(filepath.Dir(repository.filePath), 0o755); err != nil {
		return fmt.Errorf("create data directory: %w", err)
	}
	temporaryPath := repository.filePath + ".tmp"
	if err := os.WriteFile(temporaryPath, contents, 0o600); err != nil {
		return fmt.Errorf("write users: %w", err)
	}
	if err := os.Rename(temporaryPath, repository.filePath); err != nil {
		return fmt.Errorf("commit users: %w", err)
	}
	return nil
}

type server struct {
	repository  *UserRepository
	occupations []Occupation
}

func main() {
	port := flag.String("port", "8080", "HTTP port")
	dataFile := flag.String("data", "data/users.json", "JSON data file")
	flag.Parse()

	repository, err := NewUserRepository(*dataFile)
	if err != nil {
		log.Fatal(err)
	}

	application := &server{
		repository: repository,
		occupations: []Occupation{
			{ID: "software-engineer", Name: "Software Engineer"},
			{ID: "product-designer", Name: "Product Designer"},
			{ID: "data-analyst", Name: "Data Analyst"},
			{ID: "project-manager", Name: "Project Manager"},
			{ID: "qa-engineer", Name: "QA Engineer"},
			{ID: "other", Name: "Other"},
		},
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", application.handleHealth)
	mux.HandleFunc("GET /api/occupations", application.handleOccupations)
	mux.HandleFunc("GET /api/users", application.handleListUsers)
	mux.HandleFunc("POST /api/users", application.handleCreateUser)

	address := ":" + *port
	log.Printf("IT 04-1 API listening on http://localhost%s", address)
	log.Fatal(http.ListenAndServe(address, cors(mux)))
}

func (application *server) handleHealth(response http.ResponseWriter, request *http.Request) {
	writeJSON(response, http.StatusOK, map[string]string{"status": "ok"})
}

func (application *server) handleOccupations(response http.ResponseWriter, request *http.Request) {
	writeJSON(response, http.StatusOK, application.occupations)
}

func (application *server) handleListUsers(response http.ResponseWriter, request *http.Request) {
	writeJSON(response, http.StatusOK, application.repository.List())
}

func (application *server) handleCreateUser(response http.ResponseWriter, request *http.Request) {
	var payload CreateUserRequest
	decoder := json.NewDecoder(http.MaxBytesReader(response, request.Body, maxRequestSize))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&payload); err != nil {
		writeError(response, http.StatusBadRequest, "Please provide a valid JSON payload.")
		return
	}

	if message := validateCreateUser(payload, application.occupations); message != "" {
		writeError(response, http.StatusBadRequest, message)
		return
	}

	user, err := application.repository.Create(payload)
	if err != nil {
		log.Printf("create user: %v", err)
		writeError(response, http.StatusInternalServerError, "Unable to save the profile right now.")
		return
	}

	writeJSON(response, http.StatusCreated, map[string]any{
		"message": "save data success",
		"data":    user,
	})
}

func validateCreateUser(payload CreateUserRequest, occupations []Occupation) string {
	payload.FirstName = strings.TrimSpace(payload.FirstName)
	payload.LastName = strings.TrimSpace(payload.LastName)
	payload.Email = strings.TrimSpace(payload.Email)
	payload.Phone = strings.TrimSpace(payload.Phone)
	payload.BirthDate = strings.TrimSpace(payload.BirthDate)
	payload.Occupation = strings.TrimSpace(payload.Occupation)
	payload.Sex = strings.TrimSpace(payload.Sex)
	payload.Profile = strings.TrimSpace(payload.Profile)

	if payload.FirstName == "" || payload.LastName == "" || payload.Email == "" || payload.Phone == "" || payload.BirthDate == "" || payload.Occupation == "" || payload.Sex == "" || payload.Profile == "" {
		return "All fields are required."
	}
	parsedEmail, err := mail.ParseAddress(payload.Email)
	if err != nil || parsedEmail.Address != payload.Email || !strings.Contains(parsedEmail.Address, "@") {
		return "Please provide a valid email address."
	}
	if !phonePattern.MatchString(payload.Phone) {
		return "Please provide a valid phone number."
	}
	birthDate, err := time.Parse(dateLayout, payload.BirthDate)
	if err != nil || birthDate.After(time.Now()) {
		return "Please provide a valid birth date in DD/MM/YYYY format."
	}
	validOccupation := false
	for _, occupation := range occupations {
		if occupation.ID == payload.Occupation {
			validOccupation = true
			break
		}
	}
	if !validOccupation {
		return "Please select a valid occupation."
	}
	if payload.Sex != "Male" && payload.Sex != "Female" {
		return "Please select a valid sex."
	}
	if !strings.HasPrefix(payload.Profile, "data:image/") {
		return "Profile must be an image encoded as Base64."
	}
	separator := strings.Index(payload.Profile, ",")
	if separator < 0 {
		return "Profile must be an image encoded as Base64."
	}
	decodedProfile, err := base64.StdEncoding.DecodeString(payload.Profile[separator+1:])
	if err != nil || len(decodedProfile) > maxProfileSize {
		return "Profile must be an image encoded as Base64."
	}
	return ""
}

func cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(response http.ResponseWriter, request *http.Request) {
		origin := request.Header.Get("Origin")
		if origin == "http://localhost:4200" || origin == "http://127.0.0.1:4200" || origin == "" {
			response.Header().Set("Access-Control-Allow-Origin", origin)
		}
		response.Header().Set("Vary", "Origin")
		response.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		response.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		if request.Method == http.MethodOptions {
			response.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(response, request)
	})
}

func writeError(response http.ResponseWriter, status int, message string) {
	writeJSON(response, status, map[string]string{"error": message})
}

func writeJSON(response http.ResponseWriter, status int, payload any) {
	response.Header().Set("Content-Type", "application/json")
	response.WriteHeader(status)
	if err := json.NewEncoder(response).Encode(payload); err != nil {
		log.Printf("write response: %v", err)
	}
}
