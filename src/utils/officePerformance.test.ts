import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeOfficeRenderProfile,
  computeResponsiveCameraPose,
} from './officePerformance.ts';
import { OFFICE_CAMERA_PRESETS } from './officeSceneData.ts';

test('computeOfficeRenderProfile enables low-power, DPR cap, 512 shadows, and idle pause on mobile eco', () => {
  const mobileEco = computeOfficeRenderProfile({
    isMobile: true,
    isSoftwareGl: false,
    devicePixelRatio: 3,
    reducedMotion: false,
    powerMode: 'eco',
  });

  assert.equal(mobileEco.maxPixelRatio, 1.25);
  assert.equal(mobileEco.powerPreference, 'low-power');
  assert.equal(mobileEco.shadowMapSize, 512);
  assert.equal(mobileEco.useRoomEnvironment, false);
  assert.equal(mobileEco.enableAtmosphere, false);
  assert.equal(mobileEco.activeFpsCap, 30);
  assert.equal(mobileEco.pauseOnIdle, true);
});

test('computeOfficeRenderProfile keeps full quality on desktop smooth mode', () => {
  const desktopSmooth = computeOfficeRenderProfile({
    isMobile: false,
    isSoftwareGl: false,
    devicePixelRatio: 2,
    reducedMotion: false,
    powerMode: 'smooth',
  });

  assert.equal(desktopSmooth.maxPixelRatio, 2);
  assert.equal(desktopSmooth.powerPreference, 'high-performance');
  assert.equal(desktopSmooth.shadowMapSize, 1024);
  assert.equal(desktopSmooth.useRoomEnvironment, true);
  assert.equal(desktopSmooth.enableAtmosphere, true);
  assert.equal(desktopSmooth.activeFpsCap, 60);
  assert.equal(desktopSmooth.pauseOnIdle, false);
});

test('computeResponsiveCameraPose pulls back and widens FOV for portrait phones', () => {
  const desktop = computeResponsiveCameraPose(
    OFFICE_CAMERA_PRESETS.overview,
    1280 / 720,
    'overview'
  );
  const portrait = computeResponsiveCameraPose(
    OFFICE_CAMERA_PRESETS.overview,
    390 / 680,
    'overview'
  );

  assert.equal(desktop.fov, 42);
  assert.equal(portrait.fov, 50);
  assert.ok(portrait.position[2] > desktop.position[2]);
});
