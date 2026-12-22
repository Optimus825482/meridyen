import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countActiveAccessories,
  DEFAULT_OFFICE_CUSTOMIZATION,
  getDeskFinishMeta,
  normalizeOfficeCustomization,
  resolveOfficeLighting,
} from './officeCustomization.ts';

test('resolveOfficeLighting respects mood override, exposure, and lamp multiplier', () => {
  const golden = resolveOfficeLighting('light', {
    lightingMood: 'golden_hour',
    exposure: 1.15,
    lampIntensity: 1.5,
  });
  assert.equal(golden.isDarkVisual, false);
  assert.ok(golden.keyIntensity > 1.4);
  assert.ok(golden.toneMappingExposure > 1.05);
  assert.ok(golden.lampIntensity > 3.0);

  const nightOff = resolveOfficeLighting('light', {
    lightingMood: 'cozy_night',
    exposure: 1.0,
    lampIntensity: 0,
  });
  assert.equal(nightOff.isDarkVisual, true);
  assert.equal(nightOff.lampIntensity, 0);
  assert.equal(nightOff.pendantEmissiveIntensity, 0);

  const autoDark = resolveOfficeLighting('dark', {
    lightingMood: 'auto',
    exposure: 1.0,
    lampIntensity: 1.0,
  });
  assert.equal(autoDark.isDarkVisual, true);
});

test('normalizeOfficeCustomization clamps out-of-range sliders and validates custom cameras', () => {
  const normalized = normalizeOfficeCustomization({
    lightingMood: 'invalid_mood',
    exposure: 5.5,
    lampIntensity: -2,
    fovOffset: 99,
    autoOrbitSpeed: 8,
    deskFinish: 'walnut',
    defaultCameraPreset: 'shared_desk',
    accessories: { studioCat: false, dualMonitors: true },
    customCameras: [
      { id: 'c1', label: '  Yakın Masa  ', position: [1, 2, 3], target: [0, 1, 0] },
      { id: '', label: 'Bad', position: [1, 2], target: [0, 0, 0] },
    ],
  });

  assert.equal(normalized.lightingMood, 'auto');
  assert.equal(normalized.exposure, 1.3);
  assert.equal(normalized.lampIntensity, 0);
  assert.equal(normalized.fovOffset, 14);
  assert.equal(normalized.autoOrbitSpeed, 1.5);
  assert.equal(normalized.deskFinish, 'walnut');
  assert.equal(normalized.defaultCameraPreset, 'shared_desk');
  assert.equal(normalized.accessories.studioCat, false);
  assert.equal(normalized.accessories.dualMonitors, true);
  assert.equal(normalized.accessories.deskLamps, true);
  assert.equal(normalized.customCameras.length, 1);
  assert.equal(normalized.customCameras[0].label, 'Yakın Masa');
});

test('getDeskFinishMeta and countActiveAccessories return deterministic values', () => {
  const slate = getDeskFinishMeta('slate');
  assert.equal(slate.id, 'slate');
  assert.ok(slate.metalness > 0.1);

  const counts = countActiveAccessories(DEFAULT_OFFICE_CUSTOMIZATION.accessories);
  assert.equal(counts.total, 10);
  assert.equal(counts.active, 9);
});
