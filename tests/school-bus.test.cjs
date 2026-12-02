/* eslint-disable @typescript-eslint/no-require-imports -- Node.js CommonJS entry point. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { parseChildcareSchoolBus: p } = require('../scripts/school-bus.cjs');

test('운영/미운영/그 외를 구분한다', () => {
    assert.deepStrictEqual(p('운영'), { hasSchoolBus: true, status: '운영' });
    assert.deepStrictEqual(p(' 운영 '), { hasSchoolBus: true, status: '운영' });
    assert.deepStrictEqual(p('미운영'), { hasSchoolBus: false, status: '미운영' });
    for (const v of ['', undefined, null, '운용', '기타']) assert.strictEqual(p(v).status, '확인 필요');
});

test('수집 코드가 이 판정을 쓴다', () => {
    const src = fs.readFileSync(path.join(__dirname, '../scripts/fetch-data.js'), 'utf8');
    assert.match(src, /parseChildcareSchoolBus\(item\.crcargbname\)/);
    assert.doesNotMatch(src, /includes\('운용'\)/);
});
