/* eslint-disable @typescript-eslint/no-require-imports -- Node.js CommonJS helper. */
// 공개 데이터에 개인 휴대전화·이메일이 섞이지 않게 거른다. 유선·대표번호(02-, 031-, 070- 등)는 그대로 둔다.
// 전각 숫자·기호와 여러 종류의 대시를 판정용으로 바꾼다. 한 글자를 한 글자로 바꿔 위치가 그대로다.
function fold(value) {
    return value
        .replace(/[０-９（）＋／．－]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
        .replace(/[‐-―−﹘﹣]/g, '-')
        .replace(/[·•∙・‧ㆍ]/g, '.')
        .replace(/[\u00a0\u3000\u200b-\u200d\u2060\ufeff]/g, ' ')
        .replace(/∕/g, '/')
        .replace(/[～〜∼˜]/g, '~')
        .replace(/ㅡ/g, '-')
        .replace(/［/g, '[')
        .replace(/］/g, ']');
}
// 구분 기호가 있으면 앞에 영문자가 붙어도 번호로 본다. 붙여 쓴 것은 식별자 오탐을 피하려고 전화 표시 뒤만 잡는다.
// +82 (0)10, [010] 표기까지 받는다. 물결표는 세 묶음이 모두 있는 번호 꼴에서만 구분 기호가 되어 `010~020`, `10~12시` 는 걸리지 않는다.
const SEP = String.raw`[-.\s/~_]`;
const PREFIX = String.raw`(?:(?:\+|00)?82${SEP}?[(\[]?0?[)\]]?${SEP}?|[(\[]?0)1[016789]`;
const BEFORE_COMPACT = String.raw`(?:(?<![A-Za-z])|(?<=hp|hp\.|h\.p|h\.p\.|tel|tel\.|mobile|phone))`;
const MOBILE_RE = new RegExp(
    String.raw`(?<!\d)(?<!\d\.)(?:${PREFIX}(?:[)\]]|${SEP})+\d{3,4}${SEP}*\d{4}|${BEFORE_COMPACT}${PREFIX}\d{3,4}${SEP}*\d{4})(?!\d)`,
    'gi'
);

function mobileSpans(value) {
    return Array.from(fold(value).matchAll(MOBILE_RE), m => [m.index, m.index + m[0].length]);
}
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

function countPersonalData(value, counts = { mobile: 0, email: 0 }) {
    if (typeof value === 'string') {
        counts.mobile += mobileSpans(value).length;
        counts.email += (value.match(EMAIL_RE) || []).length;
    } else if (value && typeof value === 'object') {
        for (const item of Object.values(value)) countPersonalData(item, counts);
    }
    return counts;
}

/** 문자열 값에 든 휴대전화·이메일을 지운다. 전화 칸이 비면 기존 규칙대로 '-'. */
function scrubPersonalData(value, key) {
    if (typeof value === 'string') {
        let cleaned = value;
        for (const [start, end] of mobileSpans(value).reverse()) cleaned = cleaned.slice(0, start) + cleaned.slice(end);
        cleaned = cleaned.replace(EMAIL_RE, '');
        if (cleaned === value) return value;
        return key === 'phone' ? '-' : cleaned.trim();
    }
    if (Array.isArray(value)) return value.map(item => scrubPersonalData(item, key));
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrubPersonalData(v, k)]));
    }
    return value;
}

module.exports = { countPersonalData, scrubPersonalData };
