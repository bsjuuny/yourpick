'use client';

import { clearSavedInputs } from '@/utils/savedInputs';

export default function ClearSavedInputs() {
    const clear = () => {
        if (!window.confirm('이 브라우저에 저장한 우리 집 조건, 입학 전 메모, 방문 체크를 모두 지울까요? 되돌릴 수 없습니다.')) return;
        try { clearSavedInputs(localStorage); } catch { return; }
        // 메모리에 남은 상태가 다시 저장되지 않게 새로 연다.
        window.location.reload();
    };
    return (
        <button type="button" onClick={clear} className="text-xs font-bold text-slate-500 underline hover:text-indigo-600">
            우리 집 조건·메모 모두 지우기
        </button>
    );
}
