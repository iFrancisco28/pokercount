import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClient, MovementRequest, MovementType } from '../api/api-client';
import { AuthService } from './auth.service';
import { Outbox, Pending } from './outbox';

const debt = (id: string): Pending => ({ tricountId: 't', title: 'Cena', amountCents: 500, movement: { id, type: MovementType.Debt, amountCents: 500 } as MovementRequest });

describe('apuntar sin conexión', () => {
  const online = vi.spyOn(navigator, 'onLine', 'get');
  const createMovement = vi.fn();
  const make = () => TestBed.inject(Outbox);

  beforeEach(() => {
    localStorage.clear();
    online.mockReturnValue(false);
    createMovement.mockReset().mockReturnValue(of({}));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: ApiClient, useValue: { createMovement } }, { provide: AuthService, useValue: { user: () => ({ email: 'a@test.local' }) } }] });
  });

  it('con conexión no se queda nada: se envía como siempre', () => {
    online.mockReturnValue(true);
    expect(make().keep(debt('1'))).toBe(false);
    expect(make().items()).toEqual([]);
  });

  it('se guarda, sobrevive a cerrar la app y se envía una sola vez aunque se pida dos', async () => {
    expect(make().keep(debt('1'))).toBe(true);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: ApiClient, useValue: { createMovement } }, { provide: AuthService, useValue: { user: () => ({ email: 'a@test.local' }) } }] });
    const box = make();
    expect(box.items()).toHaveLength(1);
    expect(await Promise.all([box.flush(), box.flush()])).toEqual([true, true]);
    expect(createMovement).toHaveBeenCalledTimes(1);
    expect(box.items()).toEqual([]);
    expect(localStorage.length).toBe(0);
  });

  it('si el servidor sigue sin contestar, espera', async () => {
    createMovement.mockReturnValue(throwError(() => ({ status: 504 })));
    const box = make();
    box.keep(debt('1'));
    expect(await box.flush()).toBe(false);
    expect(box.items()[0].error).toBeUndefined();
  });

  it('si el servidor no lo quiere, dice por qué y sigue con los demás', async () => {
    createMovement.mockReturnValueOnce(throwError(() => ({ status: 400, response: '{"title":"Esa persona no está"}' })));
    online.mockReturnValue(false);
    const box = make();
    box.keep(debt('1'));
    box.keep(debt('2'));
    online.mockReturnValue(true);
    expect(await box.flush()).toBe(true);
    expect(box.items().map((p) => p.error)).toEqual(['Esa persona no está']);
  });
});
