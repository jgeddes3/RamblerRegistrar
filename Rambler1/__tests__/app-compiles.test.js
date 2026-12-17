// app-compiles.test.js — App.js must compile.
//
// No test renders App.js (it needs every native module at once), so a merge
// that leaves it with the same import twice, or any other syntax error,
// passed the whole suite and would have shipped an app that cannot start.
// That happened once (two sessions each added an AsyncStorage import); this
// is the guard. It compiles the file the way Metro does, without running it.
import path from 'path';
import { transformFileSync } from '@babel/core';

const compile = (file, platform) => transformFileSync(path.join(__dirname, '..', file), {
  presets: ['babel-preset-expo'],
  caller: { name: 'metro', platform },
  babelrc: false,
  configFile: false,
});

test.each(['ios', 'android', 'web'])('App.js compiles for %s', (platform) => {
  expect(() => compile('App.js', platform)).not.toThrow();
});

test('each import in App.js binds a name once', () => {
  const { code } = compile('App.js', 'ios');
  expect(typeof code).toBe('string');
  const source = require('fs').readFileSync(path.join(__dirname, '..', 'App.js'), 'utf8');
  const defaults = [...source.matchAll(/^import (\w+)(?:,| from)/gm)].map((m) => m[1]);
  const repeated = defaults.filter((name, i) => defaults.indexOf(name) !== i);
  expect(repeated).toEqual([]);
});
