'use strict';
/* V3.6 joystick direction logic: extract stickDirs from public/app.js and
   verify up=jump / down=down / left-right move / vertical-off behaviour. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const m = src.match(/\/\/ \[stickDirs\]([\s\S]*?)\/\/ \[\/stickDirs\]/);
assert(m, 'stickDirs block found in app.js');
const stickDirs = eval(m[1] + '; stickDirs');
assert.deepStrictEqual(stickDirs(0, -60, true), ['stickJump'], 'up drag = jump');
assert.deepStrictEqual(stickDirs(0, 60, true), ['stickDown'], 'down drag = down');
assert.deepStrictEqual(stickDirs(-60, 0, true), ['left'], 'left drag = left');
assert.deepStrictEqual(stickDirs(60, 0, true), ['right'], 'right drag = right');
assert.deepStrictEqual(stickDirs(60, -60, true), ['right', 'stickJump'], 'diagonal up-right = move+jump');
assert.deepStrictEqual(stickDirs(-60, 60, true), ['left', 'stickDown'], 'diagonal down-left = move+down');
assert.deepStrictEqual(stickDirs(0, -60, false), [], 'vertical off: up drag does nothing');
assert.deepStrictEqual(stickDirs(60, 60, false), ['right'], 'vertical off: only left/right');
assert.deepStrictEqual(stickDirs(5, -10, true), [], 'dead zone');
assert(src.includes("touchHeld.has('stickJump')"), 'localInput consumes stickJump as up');
assert(src.includes("settings.stickVertical ? 'none' : 'flex'"), 'jump button hidden when stick-vertical on');
console.log('touch.test.js: joystick up=jump/down=down/left/right/diagonal/off/dead-zone all ok');
