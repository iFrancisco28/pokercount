import { describe, expect, it } from 'vitest';
import { decodeKey, sameKey } from './push.service';

describe('clave de los avisos', () => {
  it('descifra base64url sin relleno', () => {
    expect([...decodeKey('-_8')]).toEqual([251, 255]);
    expect([...decodeKey('AQID')]).toEqual([1, 2, 3]);
  });

  it('detecta una suscripción hecha con otra clave', () => {
    expect(sameKey(new Uint8Array([1, 2, 3]).buffer, decodeKey('AQID'))).toBe(true);
    expect(sameKey(new Uint8Array([1, 2, 4]).buffer, decodeKey('AQID'))).toBe(false);
    expect(sameKey(null, decodeKey('AQID'))).toBe(true);
  });
});
