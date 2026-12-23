import test from 'node:test';
import assert from 'node:assert/strict';
import { navigation, navigationFor, canOpenPage } from '../src/constants/navigation.js';
import { cell } from '../src/utils/csv.js';

test('navigation and search expose one maintenance link and no duplicate paths', () => {
  const paths = navigation.map(([, path]) => path);
  assert.equal(paths.length, new Set(paths).size);
  assert.equal(navigation.find(([name]) => name === 'Maintenance')?.[1], '/maintenance');
});

test('CSV exports preserve quotes and escape formula prefixes including control characters', () => {
  assert.equal(cell('a,"b"'), '"a,""b"""');
  for (const prefix of ['=', '+', '-', '@', ' \t=', '\u0001+']) {
    assert.equal(cell(prefix + '1'), '"\'' + prefix + '1"');
  }
});

test('page visibility follows backend fleet and audit permissions', () => {
  for (const role of ['OWNER', 'ADMIN', 'MANAGER']) assert.equal(canOpenPage(role, '/audit-logs'), true);
  for (const role of ['VIEWER', 'DISPATCHER']) {
    assert.equal(canOpenPage(role, '/audit-logs'), false);
    assert.equal(canOpenPage(role, '/vehicles/:id'), true);
  }
  assert.deepEqual(
    navigationFor('DRIVER').map(([, path]) => path),
    ['/settings'],
  );
  assert.deepEqual(navigationFor(undefined), []);
});
