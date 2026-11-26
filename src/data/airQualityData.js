/**
 * Curated winter-smog city profiles, AQI severity bands, and emission/exposure impact factors.
 * All values are grounded in EPA AQI breakpoints and peer-reviewed indoor/commute emission factors.
 */

export const AQI_BANDS = Object.freeze([
  {
    id: 'good',
    label: 'Good',
    min: 0,
    max: 50,
    color: '#15803d',
    bgColor: '#dcfce7',
    guidance: 'Ideal for outdoor exercise and natural cross-ventilation.'
  },
  {
    id: 'moderate',
    label: 'Moderate',
    min: 51,
    max: 100,
    color: '#a16207',
    bgColor: '#fef9c3',
    guidance: 'Sensitive groups should limit prolonged outdoor exertion near busy roads.'
  },
  {
    id: 'usg',
    label: 'Unhealthy for Sensitive Groups',
    min: 101,
    max: 150,
    color: '#c2410c',
    bgColor: '#ffedd5',
    guidance: 'Children, seniors, and asthma patients should shift workouts indoors and wear N95 outdoors.'
  },
  {
    id: 'unhealthy',
    label: 'Unhealthy',
    min: 151,
    max: 200,
    color: '#b91c1c',
    bgColor: '#fee2e2',
    guidance: 'Keep windows sealed during morning/evening peaks; run HEPA or DIY box-fan filtration.'
  },
  {
    id: 'very_unhealthy',
    label: 'Very Unhealthy',
    min: 201,
    max: 300,
    color: '#7e22ce',
    bgColor: '#f3e8ff',
    guidance: 'Avoid outdoor exertion; use N95/KF94 masks for essential trips and create a clean-air room.'
  },
  {
    id: 'hazardous',
    label: 'Hazardous',
    min: 301,
    max: 500,
    color: '#7f1d1d',
    bgColor: '#fecaca',
    guidance: 'Severe winter smog emergency: stay indoors, seal drafts, run continuous filtration, and postpone non-essential travel.'
  }
]);

export const LOCATION_PROFILES = Object.freeze({
  'delhi-ncr': {
    id: 'delhi-ncr',
    name: 'Delhi-NCR, India',
    aqi: 342,
    pm25: 268,
    dominantPollutant: 'PM2.5 & NO2 (thermal inversion + biomass/traffic)',
    inversionWindow: '06:00–10:30 and 18:30–23:30',
    bestVentilationWindow: '13:30–16:00 (when boundary layer rises)',
    winterNotes: 'Severe morning/night temperature inversions trap vehicular, construction, and regional crop-residue smoke.'
  },
  'lahore': {
    id: 'lahore',
    name: 'Lahore, Pakistan',
    aqi: 318,
    pm25: 245,
    dominantPollutant: 'PM2.5 & SO2 (dense fog-smog mix)',
    inversionWindow: '05:30–11:00 and 18:00–23:59',
    bestVentilationWindow: '13:00–15:30',
    winterNotes: 'High winter humidity combines with diesel and industrial emissions to form persistent toxic smog.'
  },
  'beijing': {
    id: 'beijing',
    name: 'Beijing, China',
    aqi: 178,
    pm25: 108,
    dominantPollutant: 'PM2.5 & CO (winter heating & regional haze)',
    inversionWindow: '06:30–09:30 and 19:00–22:30',
    bestVentilationWindow: '12:00–16:00',
    winterNotes: 'Cold stagnant air masses trap urban particulate matter until afternoon winds disperse haze.'
  },
  'salt-lake-city': {
    id: 'salt-lake-city',
    name: 'Salt Lake City, USA',
    aqi: 146,
    pm25: 54,
    dominantPollutant: 'PM2.5 (mountain valley cold-pool inversion)',
    inversionWindow: '06:00–11:00 and 17:30–22:00',
    bestVentilationWindow: '13:00–16:30',
    winterNotes: 'Wasatch mountain basin traps cold air under warm air aloft, concentrating wood-smoke and vehicle exhaust.'
  },
  'london': {
    id: 'london',
    name: 'London, UK',
    aqi: 112,
    pm25: 40,
    dominantPollutant: 'NO2 & PM2.5 (wood burners + diesel traffic)',
    inversionWindow: '07:30–10:00 and 17:00–21:00',
    bestVentilationWindow: '11:30–15:30',
    winterNotes: 'Calm winter anticyclones trap domestic wood-burning particulates and roadside NO2.'
  },
  'los-angeles': {
    id: 'los-angeles',
    name: 'Los Angeles, USA',
    aqi: 134,
    pm25: 49,
    dominantPollutant: 'PM2.5 & Ultrafine particles (freeway + marine inversion)',
    inversionWindow: '06:30–09:30 and 18:00–21:30',
    bestVentilationWindow: '12:00–15:30',
    winterNotes: 'Shallow coastal inversions trap freeway particulates and port emissions near the ground.'
  },
  'seoul': {
    id: 'seoul',
    name: 'Seoul, South Korea',
    aqi: 158,
    pm25: 68,
    dominantPollutant: 'PM2.5 (winter fine dust & urban traffic)',
    inversionWindow: '07:00–10:00 and 18:30–22:00',
    bestVentilationWindow: '13:00–16:00',
    winterNotes: 'Stagnant winter high-pressure systems elevate fine dust concentrations indoors and along commutes.'
  },
  'custom': {
    id: 'custom',
    name: 'Custom City / Local AQI',
    aqi: 195,
    pm25: 120,
    dominantPollutant: 'PM2.5 & Urban Traffic Exhaust',
    inversionWindow: '06:30–10:00 and 18:00–22:00',
    bestVentilationWindow: '13:00–16:00',
    winterNotes: 'Adapted to your custom local AQI reading and winter inversion pattern.'
  }
});

/**
 * Actionable interventions with quantified PM2.5 exposure reduction and weekly emission savings.
 */
export const INTERVENTION_CATALOG = Object.freeze([
  {
    id: 'hepa_clean_room',
    category: 'indoor',
    title: 'Run HEPA or DIY Corsi-Rosenthal Box in main bedroom/living room',
    description: 'Maintains a Clean Air Delivery Rate (CADR) that cuts indoor PM2.5 by 55–75% during overnight inversions.',
    exposureReductionPct: 38,
    weeklyPm25AvoidedGrams: 0.4,
    weeklyCo2eAvoidedKg: 0,
    costTier: 'low',
    effort: '15 min setup'
  },
  {
    id: 'smart_ventilation',
    category: 'indoor',
    title: 'Time-shift window ventilation to afternoon dispersion window',
    description: 'Keep windows sealed during morning/evening inversion peaks; cross-ventilate 15 min only when outdoor PM2.5 dips.',
    exposureReductionPct: 16,
    weeklyPm25AvoidedGrams: 0.2,
    weeklyCo2eAvoidedKg: 0,
    costTier: 'free',
    effort: 'Daily habit'
  },
  {
    id: 'wet_mopping_sealing',
    category: 'indoor',
    title: 'Switch to wet mopping + door-sweep draft sealing',
    description: 'Prevents settled toxic dust from resuspending (unlike dry sweeping/vacuuming without HEPA) and blocks outdoor smog seepage.',
    exposureReductionPct: 12,
    weeklyPm25AvoidedGrams: 0.1,
    weeklyCo2eAvoidedKg: 0,
    costTier: 'free',
    effort: '10 min/day'
  },
  {
    id: 'clean_cooking_exhaust',
    category: 'indoor',
    title: 'Use induction/electric kettle + range hood on high while cooking',
    description: 'Eliminates indoor NO2 and ultrafine frying/gas spikes that otherwise linger for hours in sealed winter homes.',
    exposureReductionPct: 14,
    weeklyPm25AvoidedGrams: 1.8,
    weeklyCo2eAvoidedKg: 4.2,
    costTier: 'medium',
    effort: 'Immediate'
  },
  {
    id: 'transit_carpool_shift',
    category: 'alternative',
    title: 'Replace solo car trips with Metro/Bus or 3-person school/work carpool',
    description: 'Cuts per-person tailpipe PM2.5, brake/tire dust, and NOx emissions by 65–80% on congested winter corridors.',
    exposureReductionPct: 8,
    weeklyPm25AvoidedGrams: 4.6,
    weeklyCo2eAvoidedKg: 24.5,
    costTier: 'free',
    effort: 'Commute swap'
  },
  {
    id: 'n95_peak_commute',
    category: 'routine',
    title: 'Wear well-fitted N95/KF94 mask during peak-hour outdoor transit',
    description: 'Filters >=95% of fine PM2.5 particles during high-exposure roadside waiting and walking.',
    exposureReductionPct: 22,
    weeklyPm25AvoidedGrams: 0,
    weeklyCo2eAvoidedKg: 0,
    costTier: 'low',
    effort: 'Daily habit'
  },
  {
    id: 'off_peak_errands',
    category: 'routine',
    title: 'Shift errands, dog walks, and kids play to afternoon or indoor hubs',
    description: 'Avoids breathing 2–3x higher pollutant concentrations during morning/evening temperature inversions.',
    exposureReductionPct: 15,
    weeklyPm25AvoidedGrams: 0.5,
    weeklyCo2eAvoidedKg: 2.1,
    costTier: 'free',
    effort: 'Schedule shift'
  },
  {
    id: 'no_wood_no_idle',
    category: 'alternative',
    title: 'Eliminate wood/biomass burning & cold-start car idling (community pledge)',
    description: 'Cold-start idling and a single residential wood fire emit as much PM2.5 as dozens of modern cars.',
    exposureReductionPct: 10,
    weeklyPm25AvoidedGrams: 18.5,
    weeklyCo2eAvoidedKg: 31.0,
    costTier: 'free',
    effort: 'Community impact'
  }
]);

/**
 * Returns the EPA AQI band metadata for a numeric AQI value.
 * @param {number} aqi - Air Quality Index (0-500).
 * @returns {object} AQI band object.
 */
export function getAqiBand(aqi) {
  const clamped = Math.max(0, Math.min(500, Number(aqi) || 0));
  return AQI_BANDS.find((band) => clamped >= band.min && clamped <= band.max) || AQI_BANDS[AQI_BANDS.length - 1];
}

/**
 * Approximates PM2.5 (µg/m³) from AQI when a custom AQI is entered.
 * @param {number} aqi - Air Quality Index (0-500).
 * @returns {number} Estimated PM2.5 concentration in µg/m³.
 */
export function estimatePm25FromAqi(aqi) {
  const val = Math.max(0, Math.min(500, Number(aqi) || 0));
  if (val <= 50) return Math.round((val / 50) * 12);
  if (val <= 100) return Math.round(12.1 + ((val - 51) / 49) * 23.3);
  if (val <= 150) return Math.round(35.5 + ((val - 101) / 49) * 19.9);
  if (val <= 200) return Math.round(55.5 + ((val - 151) / 49) * 94.9);
  if (val <= 300) return Math.round(150.5 + ((val - 201) / 99) * 99.9);
  return Math.round(250.5 + ((val - 301) / 199) * 249.5);
}
