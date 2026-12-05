import { describe, it, expect } from 'vitest';
import {
  DEFAULT_BRAND_COLOR,
  contrastRatio,
  normalizeHexColor,
  publicBranding,
  readableTextColor,
  relativeLuminance,
} from '../branding.util';

describe('branding.util', () => {
  describe('normalizeHexColor', () => {
    it('normalises 6-digit hex, any case, optional #', () => {
      expect(normalizeHexColor('#1F5FA8')).toBe('#1f5fa8');
      expect(normalizeHexColor('1f5fa8')).toBe('#1f5fa8');
      expect(normalizeHexColor('  #ABCDEF ')).toBe('#abcdef');
    });
    it('expands a 3-digit shorthand', () => {
      expect(normalizeHexColor('#abc')).toBe('#aabbcc');
      expect(normalizeHexColor('0f0')).toBe('#00ff00');
    });
    it('rejects anything else', () => {
      expect(normalizeHexColor('red')).toBeNull();
      expect(normalizeHexColor('#12')).toBeNull();
      expect(normalizeHexColor('#1234')).toBeNull();
      expect(normalizeHexColor('#12345g')).toBeNull();
      expect(normalizeHexColor('')).toBeNull();
      expect(normalizeHexColor(null)).toBeNull();
      expect(normalizeHexColor(undefined)).toBeNull();
    });
  });

  describe('relativeLuminance', () => {
    it('is 0 for black and 1 for white', () => {
      expect(relativeLuminance('#000000')).toBeCloseTo(0, 5);
      expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 5);
    });
    it('is 0 for an invalid colour (safe)', () => {
      expect(relativeLuminance('nope')).toBe(0);
    });
  });

  describe('contrastRatio', () => {
    it('is 21 for black vs white and 1 for identical colours', () => {
      expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
      expect(contrastRatio('#1f5fa8', '#1f5fa8')).toBeCloseTo(1, 5);
    });
  });

  describe('readableTextColor', () => {
    it('picks white on a dark brand and black on a light brand', () => {
      expect(readableTextColor('#1f5fa8')).toBe('#ffffff'); // dark blue
      expect(readableTextColor('#000000')).toBe('#ffffff');
      expect(readableTextColor('#ffffff')).toBe('#000000');
      expect(readableTextColor('#ffff00')).toBe('#000000'); // bright yellow
    });
    it('falls back to the default brand foreground on invalid input', () => {
      expect(readableTextColor('garbage')).toBe(readableTextColor(DEFAULT_BRAND_COLOR));
    });
  });

  describe('publicBranding', () => {
    it('defaults the colour and computes a readable foreground when unset', () => {
      const b = publicBranding(null);
      expect(b).toEqual({
        displayName: null,
        brandColor: DEFAULT_BRAND_COLOR,
        textColor: readableTextColor(DEFAULT_BRAND_COLOR),
        supportEmail: null,
        supportUrl: null,
      });
    });
    it('passes through stored values and derives the foreground', () => {
      const b = publicBranding({ display_name: 'Acme', brand_color: '#ffff00', support_email: 'help@acme.test', support_url: 'https://acme.test' });
      expect(b.displayName).toBe('Acme');
      expect(b.brandColor).toBe('#ffff00');
      expect(b.textColor).toBe('#000000');
      expect(b.supportEmail).toBe('help@acme.test');
    });
    it('defaults an invalid stored colour rather than surfacing it', () => {
      const b = publicBranding({ display_name: null, brand_color: 'bogus', support_email: null, support_url: null });
      expect(b.brandColor).toBe(DEFAULT_BRAND_COLOR);
    });
  });
});
