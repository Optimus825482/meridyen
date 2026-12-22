import type { DevKey } from '../types';

export type StudioCityKey = 'sakarya' | 'girne';

export type WeatherCategory =
  | 'clear'
  | 'partly_cloudy'
  | 'cloudy'
  | 'fog'
  | 'rain'
  | 'storm'
  | 'snow';

export type DayPhase = 'dawn' | 'day' | 'dusk' | 'night';

export interface StudioCityMeta {
  cityKey: StudioCityKey;
  devKey: DevKey;
  cityName: string;
  countryLabel: string;
  clockCityLabel: string;
  timezone: string;
  latitude: number;
  longitude: number;
}

export const STUDIO_CITY_BY_DEV: Record<DevKey, StudioCityMeta> = {
  dev1: {
    cityKey: 'sakarya',
    devKey: 'dev1',
    cityName: 'Sakarya',
    countryLabel: 'Türkiye',
    clockCityLabel: 'İSTANBUL',
    timezone: 'Europe/Istanbul',
    latitude: 40.7569,
    longitude: 30.3783,
  },
  dev2: {
    cityKey: 'girne',
    devKey: 'dev2',
    cityName: 'Girne',
    countryLabel: 'KKTC',
    clockCityLabel: 'LEFKOŞA',
    timezone: 'Asia/Nicosia',
    latitude: 35.3364,
    longitude: 33.3192,
  },
};

export interface StudioCityWeather {
  cityKey: StudioCityKey;
  cityName: string;
  countryLabel: string;
  devKey: DevKey;
  timezone: string;
  temperatureC: number;
  feelsLikeC: number;
  humidityPct: number;
  windKmh: number;
  weatherCode: number;
  category: WeatherCategory;
  conditionLabel: string;
  isDay: boolean;
  cloudCoverPct: number;
  precipitationMm: number;
  updatedAt: string;
}

export interface StudioWeatherSnapshot {
  sakarya: StudioCityWeather;
  girne: StudioCityWeather;
  fetchedAt: string;
  source: 'open-meteo' | 'fallback';
}

export interface ZonedClockParts {
  hours: number;
  minutes: number;
  seconds: number;
  formattedHHMM: string;
  hourAngleRad: number;
  minuteAngleRad: number;
  secondAngleRad: number;
}

export function classifyWmoWeatherCode(code: number): {
  category: WeatherCategory;
  label: string;
} {
  if (code === 0) return { category: 'clear', label: 'Açık' };
  if (code === 1) return { category: 'clear', label: 'Az Bulutlu' };
  if (code === 2) return { category: 'partly_cloudy', label: 'Parçalı Bulutlu' };
  if (code === 3) return { category: 'cloudy', label: 'Çok Bulutlu' };
  if (code === 45 || code === 48) return { category: 'fog', label: 'Sisli' };
  if (code >= 51 && code <= 57) return { category: 'rain', label: 'Çiseleme' };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) {
    return { category: 'rain', label: code >= 80 ? 'Sağanak' : 'Yağmurlu' };
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return { category: 'snow', label: 'Karlı' };
  }
  if (code >= 95 && code <= 99) return { category: 'storm', label: 'Fırtınalı' };
  return { category: 'partly_cloudy', label: 'Parçalı Bulutlu' };
}

export function getZonedClockParts(date: Date, timeZone: string): ZonedClockParts {
  let hours = date.getHours();
  let minutes = date.getMinutes();
  let seconds = date.getSeconds();

  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);

    const hPart = parts.find((p) => p.type === 'hour')?.value;
    const mPart = parts.find((p) => p.type === 'minute')?.value;
    const sPart = parts.find((p) => p.type === 'second')?.value;
    if (hPart !== undefined && mPart !== undefined && sPart !== undefined) {
      hours = Number(hPart) % 24;
      minutes = Number(mPart) % 60;
      seconds = Number(sPart) % 60;
    }
  } catch {
    // Fallback to local clock if ICU timezone is unavailable
  }

  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');

  // Three.js +Z rotation is counter-clockwise, so clockwise clock motion uses negative radians
  const hourAngleRad = -(((hours % 12) + minutes / 60) / 12) * Math.PI * 2;
  const minuteAngleRad = -((minutes + seconds / 60) / 60) * Math.PI * 2;
  const secondAngleRad = -(seconds / 60) * Math.PI * 2;

  return {
    hours,
    minutes,
    seconds,
    formattedHHMM: `${hh}:${mm}`,
    hourAngleRad,
    minuteAngleRad,
    secondAngleRad,
  };
}

export function resolveDayPhase(
  hours: number,
  minutes: number,
  isDayHint?: boolean
): DayPhase {
  const totalMinutes = hours * 60 + minutes;

  // Dawn band: 05:30 - 07:30
  if (totalMinutes >= 5 * 60 + 30 && totalMinutes < 7 * 60 + 30) {
    return 'dawn';
  }
  // Dusk band: 17:15 - 19:15 (respect real seasonal sunset if Open-Meteo already reports night after 18:15)
  if (totalMinutes >= 17 * 60 + 15 && totalMinutes < 19 * 60 + 15) {
    if (isDayHint === false && totalMinutes >= 18 * 60 + 15) {
      return 'night';
    }
    return 'dusk';
  }

  if (typeof isDayHint === 'boolean') {
    return isDayHint ? 'day' : 'night';
  }
  return totalMinutes >= 7 * 60 + 30 && totalMinutes < 17 * 60 + 15 ? 'day' : 'night';
}

export function createFallbackWeatherSnapshot(now = new Date()): StudioWeatherSnapshot {
  const sakaryaClock = getZonedClockParts(now, STUDIO_CITY_BY_DEV.dev1.timezone);
  const girneClock = getZonedClockParts(now, STUDIO_CITY_BY_DEV.dev2.timezone);
  const sakaryaPhase = resolveDayPhase(sakaryaClock.hours, sakaryaClock.minutes);
  const girnePhase = resolveDayPhase(girneClock.hours, girneClock.minutes);
  const iso = now.toISOString();

  return {
    sakarya: {
      cityKey: 'sakarya',
      cityName: 'Sakarya',
      countryLabel: 'Türkiye',
      devKey: 'dev1',
      timezone: STUDIO_CITY_BY_DEV.dev1.timezone,
      temperatureC: 12,
      feelsLikeC: 11,
      humidityPct: 72,
      windKmh: 11,
      weatherCode: 2,
      category: 'partly_cloudy',
      conditionLabel: 'Parçalı Bulutlu',
      isDay: sakaryaPhase !== 'night',
      cloudCoverPct: 45,
      precipitationMm: 0,
      updatedAt: iso,
    },
    girne: {
      cityKey: 'girne',
      cityName: 'Girne',
      countryLabel: 'KKTC',
      devKey: 'dev2',
      timezone: STUDIO_CITY_BY_DEV.dev2.timezone,
      temperatureC: 17,
      feelsLikeC: 16,
      humidityPct: 64,
      windKmh: 14,
      weatherCode: 1,
      category: 'clear',
      conditionLabel: 'Az Bulutlu',
      isDay: girnePhase !== 'night',
      cloudCoverPct: 18,
      precipitationMm: 0,
      updatedAt: iso,
    },
    fetchedAt: iso,
    source: 'fallback',
  };
}

export interface ActiveStudioEnvironment {
  devKey: DevKey;
  cityMeta: StudioCityMeta;
  clock: ZonedClockParts;
  activeWeather: StudioCityWeather;
  dayPhase: DayPhase;
  isNight: boolean;
}

export function resolveActiveStudioEnvironment(
  devKey: DevKey,
  weather: StudioWeatherSnapshot | null,
  now = new Date()
): ActiveStudioEnvironment {
  const cityMeta = STUDIO_CITY_BY_DEV[devKey];
  const snapshot = weather ?? createFallbackWeatherSnapshot(now);
  const activeWeather = devKey === 'dev2' ? snapshot.girne : snapshot.sakarya;
  const clock = getZonedClockParts(now, cityMeta.timezone);
  const dayPhase = resolveDayPhase(clock.hours, clock.minutes, activeWeather.isDay);

  return {
    devKey,
    cityMeta,
    clock,
    activeWeather,
    dayPhase,
    isNight: dayPhase === 'night',
  };
}
