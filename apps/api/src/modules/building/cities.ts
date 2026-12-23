/**
 * Tamil Nadu local bodies: who approves the plan, which parking column applies,
 * the flat self-certification fee and how building costs compare with Chennai.
 *
 * Fees are the flat rates reported in the press for the 2024-25 government
 * orders (residential, all charges in one rate). They are starting values: the
 * firm can replace them. `null` means no rate could be confirmed.
 */
export interface City {
  key: string;
  name: string;
  body: 'corporation' | 'municipality' | 'town_panchayat' | 'village_panchayat';
  /** Inside the Chennai Metropolitan Area: CMDA is the planning authority. */
  cma: boolean;
  feePerSqft: number | null;
  /** Building cost compared with Chennai = 1. */
  costIndex: number;
  /** False: no published comparison was found, so a similar city was used. */
  costIndexKnown: boolean;
  coastal?: boolean;
  metro?: boolean;
  hill?: boolean;
}

const c = (
  key: string, name: string, body: City['body'], feePerSqft: number | null, costIndex: number, costIndexKnown = false,
  extra: Partial<City> = {},
): City => ({ key, name, body, cma: false, feePerSqft, costIndex, costIndexKnown, ...extra });

export const CITIES: City[] = [
  c('chennai', 'Chennai', 'corporation', 100, 1, true, { cma: true, coastal: true, metro: true }),
  c('tambaram', 'Tambaram', 'corporation', 84, 1, false, { cma: true }),
  c('avadi', 'Avadi', 'corporation', 79, 1, false, { cma: true }),
  c('cma-municipality', 'Other municipality near Chennai (CMDA area)', 'municipality', 74, 1, false, { cma: true }),
  c('cma-village', 'Village panchayat near Chennai (CMDA area)', 'village_panchayat', null, 0.95, false, { cma: true, coastal: true }),
  c('coimbatore', 'Coimbatore', 'corporation', 88, 0.91, true),
  c('madurai', 'Madurai', 'corporation', 88, 0.86, true),
  c('tiruppur', 'Tiruppur', 'corporation', 88, 0.88),
  c('tiruchirappalli', 'Tiruchirappalli (Trichy)', 'corporation', 84, 0.86),
  c('salem', 'Salem', 'corporation', 84, 0.81, true),
  c('tirunelveli', 'Tirunelveli', 'corporation', 79, 0.85, true),
  c('vellore', 'Vellore', 'corporation', 79, 0.85),
  c('erode', 'Erode', 'corporation', 79, 0.85),
  c('thoothukudi', 'Thoothukudi', 'corporation', 79, 0.85, false, { coastal: true }),
  c('other-corporation', 'Other city corporation', 'corporation', null, 0.85),
  c('municipality', 'Other municipality', 'municipality', 74, 0.83),
  c('hill-station', 'Hill station (Ooty, Kodaikanal, Yercaud)', 'municipality', null, 1.1, false, { hill: true }),
  c('town-panchayat', 'Town panchayat', 'town_panchayat', 65, 0.8),
  c('village-panchayat', 'Village panchayat', 'village_panchayat', null, 0.8),
];

export const findCity = (key: string): City | undefined => CITIES.find((x) => x.key === key);
export const authority = (city: City): string =>
  city.cma ? 'CMDA, or the local body acting for it' : 'DTCP or the local planning authority';
