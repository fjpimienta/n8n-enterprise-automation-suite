import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RfidInputDirective, applyScan } from './rfid-input.directive';
import { rfidIso15Validator } from './rfid-iso15.validator';
import { RfidScannerService } from './rfid-scanner.service';
import { RFID_SERIAL } from './rfid-serial.types';
import { FakePort, FakeSerial, flush } from './testing/fake-serial';

@Component({
  imports: [RfidInputDirective, ReactiveFormsModule],
  template: `
    <input id="a" libRfidInput [formControl]="tag" (rfidScanned)="last.set($event)" />
    <input id="b" libRfidInput libRfidInputMode="insert" [formControl]="note" />
    <input id="c" libRfidInput [formControl]="locked" [readonly]="true" />
  `,
})
class HostComponent {
  tag = new FormControl('', { nonNullable: true, validators: [rfidIso15Validator] });
  note = new FormControl('', { nonNullable: true });
  locked = new FormControl('old', { nonNullable: true });
  last = signal<string | null>(null);
}

describe('applyScan', () => {
  it('replaces the whole value', () => {
    expect(applyScan('old', 0, 3, '900255004141903', 'replace')).toEqual({
      value: '900255004141903',
      caret: 15,
    });
  });

  it('inserts at the cursor with spacing', () => {
    expect(applyScan('peso del animal ahora', 15, 15, '900255004141903', 'insert').value).toBe(
      'peso del animal 900255004141903 ahora',
    );
  });

  it('does not add spaces at the edges of an empty or spaced text', () => {
    expect(applyScan('', null, null, '900255004141903', 'insert').value).toBe('900255004141903');
    expect(applyScan('animal ', 7, 7, '900255004141903', 'insert').value).toBe(
      'animal 900255004141903',
    );
  });

  it('replaces the selection', () => {
    expect(applyScan('animal XXX fin', 7, 10, '900255004141903', 'insert').value).toBe(
      'animal 900255004141903 fin',
    );
  });
});

describe('RfidInputDirective', () => {
  let port: FakePort;

  async function setup() {
    const serial = new FakeSerial();
    port = new FakePort();
    serial.ports = [port];
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: RFID_SERIAL, useValue: serial }],
    });
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await TestBed.inject(RfidScannerService).connect();
    return fixture;
  }

  afterEach(() => TestBed.resetTestingModule());

  it('writes the scan into the focused field and updates the form control', async () => {
    const fixture = await setup();
    const input = fixture.nativeElement.querySelector('#a') as HTMLInputElement;
    document.body.appendChild(fixture.nativeElement);
    input.focus();
    port.push('UFDXB 900 255004141903*42FB\r');
    await flush();

    expect(fixture.componentInstance.tag.value).toBe('900255004141903');
    expect(fixture.componentInstance.tag.valid).toBe(true);
    expect(fixture.componentInstance.last()).toBe('900255004141903');
    fixture.nativeElement.remove();
  });

  it('ignores the scan when the field is not focused', async () => {
    const fixture = await setup();
    document.body.appendChild(fixture.nativeElement);
    port.push('UFDXB 900 255004141903\r');
    await flush();
    expect(fixture.componentInstance.tag.value).toBe('');
    fixture.nativeElement.remove();
  });

  it('never writes into a read-only field', async () => {
    const fixture = await setup();
    document.body.appendChild(fixture.nativeElement);
    (fixture.nativeElement.querySelector('#c') as HTMLInputElement).focus();
    port.push('UFDXB 900 255004141903\r');
    await flush();
    expect(fixture.componentInstance.locked.value).toBe('old');
    fixture.nativeElement.remove();
  });
});

describe('rfidIso15Validator', () => {
  it('accepts empty and exactly 15 digits only', () => {
    expect(rfidIso15Validator(new FormControl(''))).toBeNull();
    expect(rfidIso15Validator(new FormControl(null))).toBeNull();
    expect(rfidIso15Validator(new FormControl('900255004141903'))).toBeNull();
    expect(rfidIso15Validator(new FormControl('90025500414190'))).toEqual({ rfidIso15: true });
    expect(rfidIso15Validator(new FormControl('9002550041419031'))).toEqual({ rfidIso15: true });
    expect(rfidIso15Validator(new FormControl('90025500414190x'))).toEqual({ rfidIso15: true });
  });
});
