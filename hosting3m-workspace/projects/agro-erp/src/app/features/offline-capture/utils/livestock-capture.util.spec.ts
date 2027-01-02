import { LivestockCaptureKind } from '../models/capture.model';
import { animalTitle, livestockDraft, livestockInput, validateLivestockCapture } from './livestock-capture.util';

const base = { livestockId: 'a', eventDate: '2026-12-30' };
const check = (kind: LivestockCaptureKind, over: Parameters<typeof livestockInput>[0]) => validateLivestockCapture(kind, livestockInput({ ...base, ...over }), '2026-12-31');

describe('livestock capture', () => {
  it('validates each kind with the rules of the server', () => {
    expect(check('LIVESTOCK_WEIGHT', { weightKg: '410,5' })).toBeNull();
    for (const weightKg of ['', '0.5', 'x', '-3']) expect(check('LIVESTOCK_WEIGHT', { weightKg })).toContain('peso');
    expect(check('LIVESTOCK_WEIGHT', { weightKg: '400', eventDate: '2027-01-01' })).toContain('futura');
    expect(check('LIVESTOCK_WEIGHT', { weightKg: '400', livestockId: '' })).toContain('animal');
    expect(check('LIVESTOCK_HEALTH', { eventType: 'VACUNACION' })).toBeNull();
    expect(check('LIVESTOCK_HEALTH', { eventType: 'PALPACION', result: 'PREÑADA', gestationDays: '500' })).toContain('gestación');
    expect(check('LIVESTOCK_EXPENSE', { livestockId: '', category: 'MEDICINA', amount: '10' })).toBeNull();
    expect(check('LIVESTOCK_EXPENSE', { category: 'MEDICINA', amount: '0' })).toContain('monto');
    expect(check('LIVESTOCK_BIRTH', {})).toContain('sexo');
    expect(check('LIVESTOCK_BIRTH', { calfSex: 'MACHO', weightKg: 'abc' })).toContain('nacer');
  });

  it('sends only the fields of its kind, and never the company', () => {
    const payload = (kind: LivestockCaptureKind, over: Parameters<typeof livestockInput>[0]) => livestockDraft(kind, livestockInput({ ...base, ...over }), 't').payload;
    expect(payload('LIVESTOCK_WEIGHT', { weightKg: '410,5' })).toEqual({ livestock_id: 'a', event_date: '2026-12-30', weight_kg: 410.5 });
    expect(payload('LIVESTOCK_HEALTH', { eventType: 'MONTA', result: 'PREÑADA', description: ' x ' })).toEqual({ livestock_id: 'a', event_date: '2026-12-30', event_type: 'MONTA', description: 'x' });
    expect(payload('LIVESTOCK_HEALTH', { eventType: 'PALPACION', result: 'VACIA', gestationDays: '90', uterus: 'UNE', ovary: 'N/A' }))
      .toMatchObject({ resultado: 'VACIA', dias_gestacion: 0, condicion_utero: 'UNE', ovario_afectado: 'N/A' });
    expect(payload('LIVESTOCK_EXPENSE', { livestockId: '', category: 'MANEJO', amount: '10.5', unitMeasure: 'KG' }))
      .toEqual({ livestock_id: null, event_date: '2026-12-30', category: 'MANEJO', amount: 10.5, quantity: null, unit_measure: 'KG', description: null, health_event_id: null });
    expect(payload('LIVESTOCK_BIRTH', { calfSex: 'HEMBRA' })).toEqual({ livestock_id: 'a', event_date: '2026-12-30', calf_sex: 'HEMBRA', birth_weight_kg: null, notes: '' });
  });

  it('names an animal without an ear tag by its fire number', () => {
    expect(animalTitle('123')).toBe('Arete 123');
    expect(animalTitle('S/N', '45')).toBe('Fuego 45');
    expect(animalTitle('S/N')).toBe('Animal sin arete');
  });
});
