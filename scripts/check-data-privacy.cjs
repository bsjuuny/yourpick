/* eslint-disable @typescript-eslint/no-require-imports -- Node.js data verification entry point. */
// public/data 에 개인 휴대전화·이메일 형식이 있으면 실패한다. 값은 출력하지 않고 파일 이름과 개수만 알린다.
const fs = require('node:fs');
const path = require('node:path');
const { countPersonalData } = require('./personal-data.cjs');

// 게시 전 관문. 생성 필터와 일부러 다른 방식으로 본다: 구분 기호가 무엇이든 01x 로 시작하는 10~11자리면 잡는다.
// 날짜는 숫자열이 이어지지 않게 먼저 걷어 낸다.
const DATE_RE = /(?<!\d)(?:19|20)\d{2}[-./](?:0?[1-9]|1[0-2])[-./](?:0?[1-9]|[12]\d|3[01])(?!\d)/g;
const GAP = String.raw`[\s.\-/_()|~\[\]]{0,4}`;
const DIGITS = n => String.raw`(?:${GAP}\d){${n}}`;
// 국가번호는 +82 나 0082 처럼 표식이 있을 때만 본다. `-821-` 같은 유선번호 안의 82 는 국가번호가 아니다.
// 0 으로 시작하는 쪽은 `숫자-` 뒤(다른 번호의 중간 묶음)에서는 시작하지 않는다.
const LOOSE_MOBILE_RE = new RegExp(
    String.raw`(?<!\d)(?:(?:\+|00)82${GAP}(?:0${GAP})?|(?<!\d[.\-])0${GAP})1${GAP}(?:0${DIGITS(8)}|[16789]${DIGITS('7,8')})(?!\d)`,
    'g'
);

// `/`·`|` 양쪽이 각각 완성된 번호(숫자 7개 이상)면 서로 다른 번호다. 이어 붙여 판정하지 않는다.
function splitNumbers(text) {
    const digits = part => part.replace(/\D/g, '').length;
    const [first, ...rest] = text.split(/([/|])/);
    const numbers = [first];
    for (let i = 0; i < rest.length; i += 2) {
        const before = numbers[numbers.length - 1].match(/[\d\s().\-_+]*$/)[0];
        const after = rest[i + 1].match(/^[\d\s().\-_+]*/)[0];
        if (digits(before) >= 7 && digits(after) >= 7) numbers.push(rest[i + 1]);
        else numbers[numbers.length - 1] += rest[i] + rest[i + 1];
    }
    return numbers;
}

function countLooseMobile(value) {
    if (typeof value === 'string') {
        const text = value.normalize('NFKC')
            .replace(/[\p{Pd}−·•∙・‧ㆍ∕]/gu, '-')
            .replace(/\p{Cf}/gu, '')
            // NFKC 는 ㅡ(U+3161)를 U+1173 으로 바꾼다.
            .replace(/[ㅡ\u1173]/g, '-')
            .replace(DATE_RE, '#');
        return splitNumbers(text).reduce((sum, number) => sum + (number.match(LOOSE_MOBILE_RE) || []).length, 0);
    }
    if (value && typeof value === 'object') return Object.values(value).reduce((sum, item) => sum + countLooseMobile(item), 0);
    return 0;
}

function findPersonalData(dir) {
    const found = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) found.push(...findPersonalData(file));
        else if (entry.name.endsWith('.json')) {
            const data = JSON.parse(fs.readFileSync(file, 'utf8'));
            const counts = countPersonalData(data);
            counts.mobile = Math.max(counts.mobile, countLooseMobile(data));
            if (counts.mobile || counts.email) found.push({ file, ...counts });
        }
    }
    return found;
}

module.exports = { findPersonalData, countLooseMobile };

if (require.main === module) {
    const dir = path.resolve(process.argv[2] || path.join(__dirname, '../public/data'));
    const found = findPersonalData(dir);
    if (found.length > 0) {
        for (const item of found.slice(0, 20)) {
            console.error(`❌ ${path.relative(dir, item.file)}: 휴대전화 ${item.mobile}건, 이메일 ${item.email}건`);
        }
        console.error(`개인정보 형식이 ${found.length}개 파일에서 발견됐습니다.`);
        process.exit(1);
    }
    console.log('✅ 공개 데이터에 휴대전화·이메일 형식이 없습니다.');
}
