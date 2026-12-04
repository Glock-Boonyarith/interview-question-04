import { CommonModule } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, HostListener, QueryList, ViewChild, ViewChildren, inject } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';

interface Occupation {
  id: string;
  name: string;
}

interface SavedUser {
  id: number;
}

interface SaveResponse {
  message: string;
  data: SavedUser;
}

interface CalendarDay {
  date: Date;
  label: number;
  currentMonth: boolean;
  disabled: boolean;
  key: string;
}

const occupationFallback: Occupation[] = [
  { id: 'software-engineer', name: 'Software Engineer' },
  { id: 'product-designer', name: 'Product Designer' },
  { id: 'data-analyst', name: 'Data Analyst' },
  { id: 'project-manager', name: 'Project Manager' },
  { id: 'qa-engineer', name: 'QA Engineer' },
  { id: 'other', name: 'Other' },
];

function validBirthDate(control: AbstractControl): ValidationErrors | null {
  const value = control.value as string;
  if (!value) return null;
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!match) return { dateFormat: true };
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const parsed = new Date(year, month - 1, day);
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  return parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day && parsed <= today
    ? null
    : { dateFormat: true };
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent {
  private readonly http = inject(HttpClient);
  private readonly formBuilder = inject(FormBuilder);

  @ViewChild('fileInput') private fileInput?: ElementRef<HTMLInputElement>;
  @ViewChildren('formField') private formFields!: QueryList<ElementRef<HTMLElement>>;

  readonly occupations = occupationFallback;
  readonly weekdayLabels = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  readonly profileForm = this.formBuilder.nonNullable.group({
    firstName: ['', Validators.required],
    lastName: ['', Validators.required],
    email: ['', [Validators.required, Validators.email]],
    phone: ['', [Validators.required, Validators.pattern(/^\+?[0-9][0-9\s().-]{7,19}$/)]],
    birthDate: ['', [Validators.required, validBirthDate]],
    occupation: ['', Validators.required],
    sex: ['', Validators.required],
    profile: ['', Validators.required],
  });

  isSaving = false;
  isLoadingOccupations = true;
  submitted = false;
  selectedFileName = '';
  imagePreview: string | null = null;
  successMessage = '';
  errorMessage = '';
  lastCreatedId: number | null = null;
  calendarOpen = false;
  occupationOpen = false;
  calendarView = this.startOfMonth(new Date());
  private readonly today = this.startOfDay(new Date());

  constructor() {
    this.http.get<Occupation[]>('/api/occupations').subscribe({
      next: (occupations) => {
        if (occupations.length > 0) {
          this.occupations.splice(0, this.occupations.length, ...occupations);
        }
        this.isLoadingOccupations = false;
      },
      error: () => {
        this.isLoadingOccupations = false;
      },
    });
  }

  getControl(name: 'firstName' | 'lastName' | 'email' | 'phone' | 'birthDate' | 'occupation' | 'sex' | 'profile') {
    return this.profileForm.controls[name];
  }

  hasError(name: 'firstName' | 'lastName' | 'email' | 'phone' | 'birthDate' | 'occupation' | 'sex' | 'profile'): boolean {
    const control = this.getControl(name);
    return control.invalid && (control.touched || this.submitted);
  }

  trimField(name: 'firstName' | 'lastName' | 'email' | 'phone'): void {
    const control = this.profileForm.controls[name];
    control.setValue(control.value.trim());
  }

  removeWhitespace(event: Event, name: 'email' | 'phone'): void {
    const input = event.target as HTMLInputElement;
    const valueWithoutWhitespace = input.value.replace(/\s/g, '');
    if (input.value !== valueWithoutWhitespace) {
      input.value = valueWithoutWhitespace;
      input.setSelectionRange(valueWithoutWhitespace.length, valueWithoutWhitespace.length);
    }
    this.profileForm.controls[name].setValue(valueWithoutWhitespace);
  }

  formatBirthDate(event: Event): void {
    const input = event.target as HTMLInputElement;
    const digits = input.value.replace(/\D/g, '').slice(0, 8);
    let formatted = digits;
    if (digits.length > 4) {
      formatted = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
    } else if (digits.length > 2) {
      formatted = `${digits.slice(0, 2)}/${digits.slice(2)}`;
    }
    if (input.value !== formatted) {
      input.value = formatted;
      input.setSelectionRange(formatted.length, formatted.length);
    }
    this.profileForm.controls.birthDate.setValue(formatted);
  }

  get calendarMonthLabel(): string {
    return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(this.calendarView);
  }

  get selectedOccupationName(): string {
    const selected = this.occupations.find((occupation) => occupation.id === this.profileForm.controls.occupation.value);
    return selected?.name ?? (this.isLoadingOccupations ? 'Loading occupations…' : 'Select occupation');
  }

  get calendarDays(): CalendarDay[] {
    const firstOfMonth = this.startOfMonth(this.calendarView);
    const gridStart = new Date(firstOfMonth);
    gridStart.setDate(1 - firstOfMonth.getDay());
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(gridStart);
      date.setDate(gridStart.getDate() + index);
      return {
        date,
        label: date.getDate(),
        currentMonth: date.getMonth() === this.calendarView.getMonth(),
        disabled: date > this.today,
        key: this.toDateKey(date),
      };
    });
  }

  toggleCalendar(event: MouseEvent): void {
    event.stopPropagation();
    this.occupationOpen = false;
    if (this.calendarOpen) {
      this.calendarOpen = false;
      return;
    }
    this.syncCalendarViewFromInput();
    this.calendarOpen = true;
  }

  changeCalendarMonth(offset: number, event: MouseEvent): void {
    event.stopPropagation();
    const nextMonth = new Date(this.calendarView.getFullYear(), this.calendarView.getMonth() + offset, 1);
    const maxMonth = this.startOfMonth(this.today);
    if (nextMonth > maxMonth) return;
    this.calendarView = nextMonth;
  }

  isNextMonthDisabled(): boolean {
    return this.calendarView.getFullYear() === this.today.getFullYear() && this.calendarView.getMonth() === this.today.getMonth();
  }

  isToday(date: Date): boolean {
    return this.toDateKey(date) === this.toDateKey(this.today);
  }

  isSelectedDate(date: Date): boolean {
    const value = this.profileForm.controls.birthDate.value;
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
    return !!match && this.toDateKey(date) === `${match[3]}-${match[2]}-${match[1]}`;
  }

  selectCalendarDay(day: CalendarDay, event: MouseEvent): void {
    event.stopPropagation();
    if (day.disabled) return;
    this.setBirthDate(day.date);
    this.calendarOpen = false;
  }

  selectToday(event: MouseEvent): void {
    event.stopPropagation();
    this.setBirthDate(this.today);
    this.calendarOpen = false;
  }

  clearBirthDate(event: MouseEvent): void {
    event.stopPropagation();
    this.profileForm.controls.birthDate.setValue('');
    this.profileForm.controls.birthDate.markAsTouched();
    this.calendarOpen = false;
  }

  toggleOccupation(event: MouseEvent): void {
    event.stopPropagation();
    this.calendarOpen = false;
    this.occupationOpen = !this.occupationOpen;
  }

  selectOccupation(id: string, event: MouseEvent): void {
    event.stopPropagation();
    this.profileForm.controls.occupation.setValue(id);
    this.profileForm.controls.occupation.markAsTouched();
    this.occupationOpen = false;
  }

  @HostListener('document:click')
  closeFloatingMenus(): void {
    this.calendarOpen = false;
    this.occupationOpen = false;
  }

  onUploadKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    this.fileInput?.nativeElement.click();
  }

  onUploadClick(event: MouseEvent): void {
    if ((event.target as HTMLElement).closest('label')) return;
    this.fileInput?.nativeElement.click();
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    this.errorMessage = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      this.profileForm.controls.profile.setValue('');
      this.selectedFileName = '';
      this.imagePreview = null;
      this.errorMessage = 'Please choose an image file for the profile.';
      input.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      this.profileForm.controls.profile.setValue('');
      this.selectedFileName = '';
      this.imagePreview = null;
      this.errorMessage = 'Profile image must be 5 MB or smaller.';
      input.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const base64 = typeof reader.result === 'string' ? reader.result : '';
      this.profileForm.controls.profile.setValue(base64);
      this.profileForm.controls.profile.markAsTouched();
      this.selectedFileName = file.name;
      this.imagePreview = base64;
    };
    reader.readAsDataURL(file);
  }

  save(): void {
    this.submitted = true;
    this.successMessage = '';
    this.errorMessage = '';
    if (this.profileForm.invalid) {
      this.profileForm.markAllAsTouched();
      this.focusFirstInvalidField();
      return;
    }

    this.isSaving = true;
    this.http.post<SaveResponse>('/api/users', this.profileForm.getRawValue()).subscribe({
      next: (response) => {
        this.lastCreatedId = response.data.id;
        this.successMessage = `${response.message} · User ID ${response.data.id}`;
        this.isSaving = false;
        this.resetForm();
      },
      error: (error: HttpErrorResponse) => {
        this.isSaving = false;
        this.errorMessage = this.getApiError(error);
      },
    });
  }

  clear(): void {
    this.successMessage = '';
    this.errorMessage = '';
    this.lastCreatedId = null;
    this.resetForm();
  }

  private resetForm(): void {
    this.profileForm.reset({ firstName: '', lastName: '', email: '', phone: '', birthDate: '', occupation: '', sex: '', profile: '' });
    this.profileForm.markAsPristine();
    this.profileForm.markAsUntouched();
    this.submitted = false;
    this.selectedFileName = '';
    this.imagePreview = null;
    this.calendarOpen = false;
    this.occupationOpen = false;
    if (this.fileInput) this.fileInput.nativeElement.value = '';
  }

  private setBirthDate(date: Date): void {
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    this.profileForm.controls.birthDate.setValue(`${day}/${month}/${date.getFullYear()}`);
    this.profileForm.controls.birthDate.markAsTouched();
  }

  private syncCalendarViewFromInput(): void {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(this.profileForm.controls.birthDate.value);
    if (!match) {
      this.calendarView = this.startOfMonth(this.today);
      return;
    }
    const parsedDate = new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
    this.calendarView = Number.isNaN(parsedDate.getTime()) ? this.startOfMonth(this.today) : this.startOfMonth(parsedDate);
  }

  private startOfMonth(date: Date): Date {
    return new Date(date.getFullYear(), date.getMonth(), 1);
  }

  private startOfDay(date: Date): Date {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  private toDateKey(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  private focusFirstInvalidField(): void {
    const invalidIndex = [
      'firstName', 'lastName', 'email', 'phone', 'profile', 'birthDate', 'occupation', 'sex',
    ].findIndex((name) => this.hasError(name as 'firstName' | 'lastName' | 'email' | 'phone' | 'birthDate' | 'occupation' | 'sex' | 'profile'));
    const field = this.formFields?.toArray()[invalidIndex];
    if (!field) return;
    field.nativeElement.focus({ preventScroll: true });
    field.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  private getApiError(error: HttpErrorResponse): string {
    if (typeof error.error?.error === 'string') return error.error.error;
    if (error.status === 0) return 'The API is unavailable. Start the Go server and try again.';
    return 'Something went wrong while saving the profile. Please try again.';
  }
}
