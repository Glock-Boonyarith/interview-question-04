package main

import (
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestValidateCreateUser(t *testing.T) {
	validProfile := "data:image/png;base64," + base64.StdEncoding.EncodeToString([]byte("profile"))
	valid := CreateUserRequest{
		FirstName: "Ada", LastName: "Lovelace",
		Email: "person@example.com", Phone: "+66 81 234 5678", BirthDate: "04/12/1990",
		Occupation: "software-engineer", Sex: "Female", Profile: validProfile,
	}
	occupations := []Occupation{{ID: "software-engineer", Name: "Software Engineer"}}
	if message := validateCreateUser(valid, occupations); message != "" {
		t.Fatalf("expected valid payload, got %q", message)
	}
	valid.Email = "invalid"
	if message := validateCreateUser(valid, occupations); message == "" {
		t.Fatal("expected invalid email to fail validation")
	}
}

func TestCreateUserEndpoint(t *testing.T) {
	temporaryDirectory := t.TempDir()
	repository, err := NewUserRepository(filepath.Join(temporaryDirectory, "users.json"))
	if err != nil {
		t.Fatal(err)
	}
	application := &server{repository: repository, occupations: []Occupation{{ID: "other", Name: "Other"}}}
	profile := "data:image/png;base64," + base64.StdEncoding.EncodeToString([]byte("profile"))
	body := `{"firstName":"Ada","lastName":"Lovelace","email":"person@example.com","phone":"0812345678","birthDate":"04/12/1990","occupation":"other","sex":"Female","profile":"` + profile + `"}`
	request := httptest.NewRequest(http.MethodPost, "/api/users", strings.NewReader(body))
	response := httptest.NewRecorder()
	application.handleCreateUser(response, request)
	if response.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", response.Code, response.Body.String())
	}
	if !strings.Contains(response.Body.String(), `"id":1`) {
		t.Fatalf("expected generated ID, got %s", response.Body.String())
	}
	if _, err := os.Stat(filepath.Join(temporaryDirectory, "users.json")); err != nil {
		t.Fatalf("expected persisted users file: %v", err)
	}
}
