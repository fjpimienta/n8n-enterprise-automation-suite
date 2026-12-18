import { diagnose, diagnosisMessage } from './diagnosis';

describe('diagnose', () => {
  it('maps the main pain to a solution', () => {
    expect(diagnose({ business: 'services', pain: 'attendance' })).toEqual({ primary: 'jornada', secondary: null });
    expect(diagnose({ business: 'commerce', pain: 'manual' })).toEqual({ primary: 'automation', secondary: null });
    expect(diagnose({ pain: 'online' }).primary).toBe('web');
    expect(diagnose({ pain: 'slow' }).primary).toBe('vps');
    expect(diagnose({ pain: 'email' }).primary).toBe('email');
  });

  it('suggests the own system of the business type', () => {
    expect(diagnose({ business: 'hotel', pain: 'operations' })).toEqual({ primary: 'hotel', secondary: null });
    expect(diagnose({ business: 'agro', pain: 'attendance' })).toEqual({ primary: 'jornada', secondary: 'agro' });
    expect(diagnose({ business: 'hotel', pain: 'other' })).toEqual({ primary: 'hotel', secondary: null });
  });

  it('falls back to a conversation', () => {
    expect(diagnose({ business: 'other', pain: 'other' })).toEqual({ primary: 'talk', secondary: null });
    expect(diagnose({ business: 'services', pain: 'operations' }).primary).toBe('automation');
  });
});

describe('diagnosisMessage', () => {
  it('lists every answer and the recommendation, with no price', () => {
    const text = diagnosisMessage({ business: 'hotel', size: '11-50', pain: 'attendance', today: 'paper', urgency: 'now' }, 'Jornada');
    expect(text).toContain('Negocio: Hotel u hospedaje.');
    expect(text).toContain('Personas: 11 a 50.');
    expect(text).toContain('Me preocupa: Controlar asistencia y horas del personal.');
    expect(text).toContain('Hoy uso: Papel o libreta.');
    expect(text).toContain('Lo necesito: Lo antes posible.');
    expect(text).toContain('Me recomendaron: Jornada.');
    expect(text).not.toMatch(/\$\s?\d/);
  });
});
