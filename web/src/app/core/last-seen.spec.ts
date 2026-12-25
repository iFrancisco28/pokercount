import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from './auth.service';
import { LastSeen } from './last-seen';

describe('lo último visto', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideHttpClient()] });
  });

  it('se recuerda para quien lo vio y se borra al cerrar sesión', () => {
    const auth = TestBed.inject(AuthService);
    const seen = TestBed.inject(LastSeen);
    auth.loginDev('ana@test.local');
    seen.put('t/1', { name: 'Los jueves' });
    expect(seen.get<{ name: string }>('t/1')?.data.name).toBe('Los jueves');
    auth.loginDev('luis@test.local');
    expect(seen.get('t/1')).toBeNull();
    auth.forget();
    expect(Object.keys(localStorage)).toEqual([]);
  });

  it('no crece sin parar: se queda con lo más reciente', () => {
    TestBed.inject(AuthService).loginDev('ana@test.local');
    const seen = TestBed.inject(LastSeen);
    for (let i = 0; i < 60; i++) seen.put('game/' + i, i);
    expect(seen.get('game/59')?.data).toBe(59);
    expect(Object.keys(localStorage).length).toBeLessThanOrEqual(41);
  });
});
