import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyWmoWeatherCode,
  createFallbackWeatherSnapshot,
  getZonedClockParts,
  resolveActiveStudioEnvironment,
  resolveDayPhase,
  STUDIO_CITY_BY_DEV,
} from './officeWeather.ts';

test('getZonedClockParts maps Erkan to Istanbul (UTC+3) and Yigit to Nicosia (winter UTC+2)', () => {
  // 2026-12-21T12:30:00Z -> Istanbul 15:30, Nicosia 14:30
  const utcNoonHalf = new Date('2026-12-21T12:30:00Z');
  const istanbul = getZonedClockParts(utcNoonHalf, STUDIO_CITY_BY_DEV.dev1.timezone);
  const nicosia = getZonedClockParts(utcNoonHalf, STUDIO_CITY_BY_DEV.dev2.timezone);

  assert.equal(istanbul.hours, 15);
  assert.equal(istanbul.minutes, 30);
  assert.equal(istanbul.formattedHHMM, '15:30');

  assert.equal(nicosia.hours, 14);
  assert.equal(nicosia.minutes, 30);
  assert.equal(nicosia.formattedHHMM, '14:30');

  // Clockwise angles are negative radians; 15:30 should have minute hand pointing down (-PI)
  assert.ok(Math.abs(istanbul.minuteAngleRad - -Math.PI) < 0.01);
  assert.notEqual(istanbul.hourAngleRad, nicosia.hourAngleRad);
});

test('classifyWmoWeatherCode maps clear, cloudy, fog, rain, snow, and storm codes cleanly', () => {
  assert.equal(classifyWmoWeatherCode(0).category, 'clear');
  assert.equal(classifyWmoWeatherCode(2).category, 'partly_cloudy');
  assert.equal(classifyWmoWeatherCode(3).category, 'cloudy');
  assert.equal(classifyWmoWeatherCode(45).category, 'fog');
  assert.equal(classifyWmoWeatherCode(63).category, 'rain');
  assert.equal(classifyWmoWeatherCode(73).category, 'snow');
  assert.equal(classifyWmoWeatherCode(95).category, 'storm');
});

test('resolveDayPhase distinguishes dawn, day, dusk, and night accurately', () => {
  assert.equal(resolveDayPhase(6, 15, true), 'dawn');
  assert.equal(resolveDayPhase(13, 0, true), 'day');
  assert.equal(resolveDayPhase(17, 45, true), 'dusk');
  assert.equal(resolveDayPhase(22, 10, false), 'night');
  assert.equal(resolveDayPhase(2, 30, false), 'night');
});

test('resolveActiveStudioEnvironment selects Sakarya for Erkan and Girne for Yigit', () => {
  const now = new Date('2026-12-21T20:00:00Z'); // 23:00 Istanbul, 22:00 Nicosia -> night for both
  const snapshot = createFallbackWeatherSnapshot(now);

  const erkanEnv = resolveActiveStudioEnvironment('dev1', snapshot, now);
  assert.equal(erkanEnv.cityMeta.clockCityLabel, 'İSTANBUL');
  assert.equal(erkanEnv.activeWeather.cityName, 'Sakarya');
  assert.equal(erkanEnv.isNight, true);

  const yigitEnv = resolveActiveStudioEnvironment('dev2', snapshot, now);
  assert.equal(yigitEnv.cityMeta.clockCityLabel, 'LEFKOŞA');
  assert.equal(yigitEnv.activeWeather.cityName, 'Girne');
  assert.equal(yigitEnv.isNight, true);
});
