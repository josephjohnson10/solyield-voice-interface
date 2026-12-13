import { describe, expect, it } from 'vitest';
import { applyDomainAdaptation, buildDomainPrompt } from '../src/domainProcessor.js';

describe('Context-Gated Domain Adaptation', () => {
  it('fixes domain acronyms and typos when solar/electrical/battery context is active', () => {
    const mppt = applyDomainAdaptation(
      'On m p p t two, string one reads 650 volts d c.',
      { domain: 'solar', protectedTerms: ['MPPT', 'DC'] },
    );
    expect(mppt.adaptedText).toContain('MPPT');
    expect(mppt.adaptedText).toContain('DC');
    expect(mppt.appliedCorrections.length).toBeGreaterThanOrEqual(2);

    const kwh = applyDomainAdaptation(
      'The plant generated 125.4 kilowatt hours and inverter is de rating.',
      { domain: 'solar' },
    );
    expect(kwh.adaptedText).toContain('125.4 kWh');
    expect(kwh.adaptedText).toContain('derating');

    const bess = applyDomainAdaptation(
      'Battery b e s s zero seven is charging at 5kW. Also BESS0, 7 and BESS-0-7 on MPPT2.',
      { domain: 'battery' },
    );
    expect(bess.adaptedText).toContain('BESS');
    expect(bess.adaptedText).toContain('5 kW');
    expect(bess.adaptedText).toContain('BESS-07');
    expect(bess.adaptedText).not.toContain('BESS-0-7');

    const mppt2 = applyDomainAdaptation('On MPPT2 string 1 reads 650 volts DC.', {
      domain: 'electrical',
    });
    expect(mppt2.adaptedText).toBe('On MPPT 2 string 1 reads 650 V DC.');

    const ids = applyDomainAdaptation(
      'Site PV1024 and P V 1 0 2 4 and SY006 alarm 0 3 9 at 85% s o c. Label S G 1 1 0 C X, current 500 milliamps.',
      { domain: 'solar' },
    );
    expect(ids.adaptedText).toContain('PV-1024');
    expect(ids.adaptedText).not.toContain('PV1024');
    expect(ids.adaptedText).toContain('SY-006');
    expect(ids.adaptedText).toContain('alarm 039');
    expect(ids.adaptedText).toContain('SOC');
    expect(ids.adaptedText).toContain('SG110CX');
    expect(ids.adaptedText).toContain('500 mA');
  });

  it('never overcorrects general prose (A11 / A12 safety)', () => {
    const a11 = applyDomainAdaptation(
      'The train is delayed by twenty minutes. Please meet me at platform three, not platform thirteen.',
      { domain: 'general' },
    );
    expect(a11.adaptedText).toBe(
      'The train is delayed by twenty minutes. Please meet me at platform three, not platform thirteen.',
    );
    expect(a11.appliedCorrections).toHaveLength(0);

    const a12 = applyDomainAdaptation(
      'The string on my bag is damaged. I need a new one before tomorrow.',
      { domain: 'general' },
    );
    expect(a12.adaptedText).not.toContain('solar string');
    expect(a12.appliedCorrections).toHaveLength(0);
  });

  it('flags speaker uncertainty and repetition artifacts without inventing values', () => {
    const a15 = applyDomainAdaptation(
      'The label says S G one one zero C X. I cannot read the last digit of the serial number.',
      { domain: 'service' },
    );
    expect(a15.uncertaintyFlags).toContain('speaker_expressed_uncertainty');

    const prompt = buildDomainPrompt({ domain: 'solar', protectedTerms: ['PV-1024', 'MPPT'] });
    expect(prompt).toContain('PV-1024');
    expect(prompt).toContain('MPPT');
  });

  it('preserves sentence-initial capitalization and normalizes billing rupees & compact service times', () => {
    const t02 = applyDomainAdaptation('Inverter 3 is rated at 25 kW.', {
      domain: 'solar',
      protectedTerms: ['PV', 'MPPT', 'kWh', 'kW', 'inverter'],
    });
    expect(t02.adaptedText).toBe('Inverter 3 is rated at 25 kW.');
    expect(t02.appliedCorrections.some((c) => c.rule === 'protected_case:inverter')).toBe(false);

    const t07 = applyDomainAdaptation('Invoice, 12,500 rupees. Discount, 15%, not 50%.', {
      domain: 'billing',
      protectedTerms: ['INR'],
    });
    expect(t07.adaptedText).toContain('INR 12,500');

    const t09 = applyDomainAdaptation('Inspection for SY-006. 12th of January, 2027, 915 AM IST.', {
      domain: 'service',
      protectedTerms: ['IST'],
    });
    expect(t09.adaptedText).toContain('09:15 AM IST');

    const distilT01 = applyDomainAdaptation(
      'Site PV, one 0,24, generated 125.4 kilowatt hours yesterday. Battery BESS zero seven and S Y zero zero six.',
      { domain: 'solar' },
    );
    expect(distilT01.adaptedText).toContain('PV-1024');
    expect(distilT01.adaptedText).toContain('BESS-07');
    expect(distilT01.adaptedText).toContain('SY-006');
  });
});
