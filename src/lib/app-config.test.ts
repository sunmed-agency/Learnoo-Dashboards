import assert from 'node:assert/strict';
import test from 'node:test';
import { appConfigFormErrors, appConfigPayload, appConfigToForm, newTextRow, serverErrorsFor, type AppConfig } from './app-config.ts';

const config = (): AppConfig => ({
  version: 1,
  maintenance: { enabled: false, message_ar: null, message_en: 'Back soon' },
  player: { heartbeat_seconds: 15, speeds: [1.5, 0.5, 1], sleep_timer_minutes: [30, 0, 10], resume_min_seconds: 15 },
  protection: { capture_check_seconds: 3, app_scan_seconds: 5, watermark_move_seconds: 10 },
  auth: { otp_resend_seconds: 81 },
  home: { sections: ['subjects', 'banners', 'continue_watching'] },
  texts: { ar: { 'course.watch': 'شاهد الدرس' }, en: {} },
});

test('the form keeps the server order, puts hidden sections last and drops unknown ones', () => {
  const form = appConfigToForm(config());
  assert.deepEqual(form.sections.slice(0, 2), [{ name: 'subjects', visible: true }, { name: 'continue_watching', visible: true }]);
  assert.equal(form.sections.length, 7);
  assert.equal(form.sections.slice(2).every((section) => !section.visible), true);
  assert.deepEqual(form.speeds, [0.5, 1, 1.5]);
  assert.deepEqual(form.sleepTimerMinutes, [0, 10, 30]);
  assert.equal(form.numbers['auth.otp_resend_seconds'], '81');
  assert.deepEqual(form.texts.ar.map(({ key, text }) => [key, text]), [['course.watch', 'شاهد الدرس']]);
});

test('the payload sends visible sections in order, always the normal speed, and no blank text rows', () => {
  const form = appConfigToForm(config());
  form.speeds = [2];
  form.texts.en = [newTextRow(' home.title ', 'Home'), newTextRow('', '  ')];
  const payload = appConfigPayload(form);
  assert.deepEqual(payload.home.sections, ['subjects', 'continue_watching']);
  assert.deepEqual(payload.player.speeds, [1, 2]);
  assert.deepEqual(payload.texts.en, { 'home.title': 'Home' });
  assert.equal(payload.maintenance.message_ar, null);
  assert.equal(payload.maintenance.message_en, 'Back soon');
  assert.deepEqual(appConfigFormErrors(form), {});
});

test('problems are found before the server is asked', () => {
  const form = appConfigToForm(config());
  form.numbers['player.heartbeat_seconds'] = '4';
  form.numbers['auth.otp_resend_seconds'] = '1.5';
  form.sections = form.sections.map((section) => ({ ...section, visible: false }));
  form.sleepTimerMinutes = [];
  const bad = newTextRow('course watch', 'x');
  const repeated = newTextRow('course.watch', 'x');
  const empty = newTextRow('home.title', ' ');
  form.texts.ar = [...form.texts.ar, bad, repeated, empty];
  const errors = appConfigFormErrors(form);
  assert.equal(errors['player.heartbeat_seconds'], 'numberRange');
  assert.equal(errors['auth.otp_resend_seconds'], 'numberRange');
  assert.equal(errors['home.sections'], 'sectionsEmpty');
  assert.equal(errors['player.sleep_timer_minutes'], 'sleepTimerEmpty');
  assert.equal(errors[`texts.ar.${bad.id}`], 'textKeyInvalid');
  assert.equal(errors[`texts.ar.${repeated.id}`], 'textKeyDuplicate');
  assert.equal(errors[`texts.ar.${empty.id}`], 'textEmpty');
});

test('server errors are matched by field and by what is under it', () => {
  const errors = { 'player.speeds.1': ['too high'], 'player.speeds': ['needs 1'], 'player.sleep_timer_minutes.0': ['bad'] };
  assert.deepEqual(serverErrorsFor(errors, 'player.speeds'), ['too high', 'needs 1']);
  assert.deepEqual(serverErrorsFor(errors, 'home.sections'), []);
  assert.deepEqual(serverErrorsFor(null, 'player.speeds'), []);
});
