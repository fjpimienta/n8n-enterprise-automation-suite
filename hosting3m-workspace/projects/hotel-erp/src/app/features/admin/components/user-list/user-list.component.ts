import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { CompanyMember, MemberForm, isSelf, roleLabel } from '../../logic/member-access';
import { MemberService } from '../../services/member.service';
import { UserFormModalComponent } from '../user-form-modal/user-form-modal.component';

/** Staff of the hotel: register people, change their role or password and give or remove their access. ADMIN only (route guard). */
@Component({
  selector: 'app-user-list',
  standalone: true,
  imports: [UserFormModalComponent],
  templateUrl: './user-list.component.html',
  styleUrl: './user-list.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class UserListComponent implements OnInit {
  readonly service = inject(MemberService);

  readonly modalOpen = signal(false);
  readonly selected = signal<CompanyMember | null>(null);
  readonly saving = signal(false);
  readonly saveError = signal('');
  readonly notice = signal('');
  readonly actionError = signal('');
  readonly roleLabel = roleLabel;

  ngOnInit(): void {
    void this.service.load();
  }

  self(member: CompanyMember): boolean {
    return isSelf(member, this.service.currentEmail());
  }

  open(member: CompanyMember | null): void {
    this.selected.set(member);
    this.saveError.set('');
    this.notice.set('');
    this.actionError.set('');
    this.modalOpen.set(true);
  }

  async save(form: MemberForm): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    this.saveError.set('');
    const member = this.selected();
    try {
      if (member) {
        await this.service.update(form, member);
        this.notice.set('Cambios guardados.');
      } else {
        this.notice.set(await this.service.add(form)
          ? 'Empleado registrado. Ya puede iniciar sesión con su correo y la contraseña que capturaste.'
          : 'Esta persona ya tenía una cuenta: se le dio acceso al hotel. Entra con su contraseña de siempre; la que capturaste no se usó.');
      }
      this.modalOpen.set(false);
      await this.service.load();
    } catch (e) {
      this.saveError.set((e as Error).message);
    } finally {
      this.saving.set(false);
    }
  }

  async toggleAccess(member: CompanyMember): Promise<void> {
    if (this.saving()) return;
    const name = `${member.names ?? ''} ${member.lastname ?? ''}`.trim() || member.email;
    const question = member.is_active
      ? `¿Quitar el acceso de ${name}?\n\nNo podrá volver a iniciar sesión. Si tiene una sesión abierta, puede seguir activa hasta 8 horas.`
      : `¿Devolver el acceso a ${name}?`;
    if (!window.confirm(question)) return;
    this.saving.set(true);
    this.notice.set('');
    this.actionError.set('');
    try {
      await this.service.setActive(member, !member.is_active);
      this.notice.set(member.is_active ? `Se quitó el acceso de ${name}.` : `${name} ya puede iniciar sesión.`);
      await this.service.load();
    } catch (e) {
      this.actionError.set((e as Error).message);
    } finally {
      this.saving.set(false);
    }
  }
}
