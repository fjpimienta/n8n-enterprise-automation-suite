import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CompanyMember, EMPTY_MEMBER_FORM } from '../../logic/member-access';
import { MemberService } from '../../services/member.service';
import { UserListComponent } from './user-list.component';

const ana: CompanyMember =
  { id_company: 1, email: 'ana@example.test', names: 'Ana', lastname: null, phone: null, role: 'EDITOR', is_active: true, profile_managed_here: true };

describe('UserListComponent', () => {
  let fixture: ComponentFixture<UserListComponent>;
  let component: UserListComponent;
  const service = {
    members: signal([ana]), loading: signal(false), error: signal(''), currentEmail: () => 'boss@example.test',
    load: vi.fn(async () => {}), add: vi.fn(), update: vi.fn(), setActive: vi.fn()
  };
  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({ imports: [UserListComponent], providers: [{ provide: MemberService, useValue: service }] });
    fixture = TestBed.createComponent(UserListComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('shows how many people there are, and the role next to the actions of each one', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-test="count"]')!.textContent!.trim()).toBe('1 persona');
    const footer = el.querySelector('[data-test="member"] .card-footer')!;
    expect(footer.querySelector('.badge')!.textContent).toBe(component.roleLabel('EDITOR'));
    expect(footer.querySelectorAll('button')).toHaveLength(2);
  });

  it('keeps the role of the owner visible, without actions', () => {
    service.members.set([{ ...ana, role: 'OWNER' }]);
    fixture.detectChanges();
    const footer = (fixture.nativeElement as HTMLElement).querySelector('[data-test="member"] .card-footer')!;
    expect(footer.querySelector('.badge')).not.toBeNull();
    expect(footer.querySelectorAll('button')).toHaveLength(0);
    service.members.set([ana]);
  });

  it('says that the captured password was not used when the account already existed', async () => {
    service.add.mockResolvedValue(false);
    component.open(null);
    await component.save({ ...EMPTY_MEMBER_FORM });
    fixture.detectChanges();
    expect(text()).toContain('la que capturaste no se usó');
    expect(component.modalOpen()).toBe(false);
    expect(service.load).toHaveBeenCalledTimes(2);
  });

  it('keeps the form open and shows the reason when the save fails', async () => {
    service.add.mockRejectedValue(new Error('Ya pertenece a la empresa'));
    component.open(null);
    await component.save({ ...EMPTY_MEMBER_FORM });
    fixture.detectChanges();
    expect(component.modalOpen()).toBe(true);
    expect(component.notice()).toBe('');
    expect(text()).toContain('Ya pertenece a la empresa');
  });

  it('removes the access only after confirming', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await component.toggleAccess(ana);
    expect(service.setActive).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    await component.toggleAccess(ana);
    expect(service.setActive).toHaveBeenCalledWith(ana, false);
    expect(component.notice()).toContain('Se quitó el acceso de Ana');
    confirm.mockRestore();
  });
});
