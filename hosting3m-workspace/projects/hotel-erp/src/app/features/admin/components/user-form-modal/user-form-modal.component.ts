import { ChangeDetectionStrategy, Component, OnInit, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ASSIGNABLE_ROLES, CompanyMember, EMPTY_MEMBER_FORM, MemberForm, canEditProfile, isSelf, memberFormError, roleLabel } from '../../logic/member-access';

/** Form to register or edit one person. Created when it opens, so it always starts clean and never keeps a typed password. */
@Component({
  selector: 'app-user-form-modal',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './user-form-modal.component.html',
  styleUrl: './user-form-modal.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class UserFormModalComponent implements OnInit {
  readonly member = input<CompanyMember | null>(null);
  readonly currentEmail = input('');
  readonly saving = input(false);
  /** Error answered by the server. */
  readonly serverError = input('');

  readonly closed = output<void>();
  readonly save = output<MemberForm>();

  form: MemberForm = { ...EMPTY_MEMBER_FORM };
  readonly formError = signal('');
  readonly showPassword = signal(false);
  readonly profileEditable = computed(() => canEditProfile(this.member(), this.currentEmail()));
  readonly self = computed(() => isSelf(this.member(), this.currentEmail()));
  /** The two hotel roles, plus the current one when the person already has another. */
  readonly roles = computed(() => {
    const current = this.member()?.role;
    return !current || ASSIGNABLE_ROLES.some(r => r.value === current)
      ? ASSIGNABLE_ROLES : [...ASSIGNABLE_ROLES, { value: current, label: roleLabel(current), hint: '' }];
  });

  ngOnInit(): void {
    const m = this.member();
    if (m) this.form = { email: m.email, names: m.names ?? '', lastname: m.lastname ?? '', phone: m.phone ?? '', role: m.role, password: '' };
  }

  roleHint(): string {
    return this.roles().find(r => r.value === this.form.role)?.hint ?? '';
  }

  submit(): void {
    if (this.saving()) return;
    const error = memberFormError(this.form, this.member(), this.currentEmail());
    this.formError.set(error);
    if (!error) this.save.emit({ ...this.form });
  }
}
