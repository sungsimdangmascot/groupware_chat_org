/*
 * [공지사항 화면 상태]
 * 현재 로그인 사용자, 상세로 열어 둔 공지, 수정 중인 공지 번호를 분리한다.
 * 목록은 항상 /api/notices의 DB 응답으로 다시 그리므로 브라우저에 가짜 데이터를 저장하지 않는다.
 */
let currentUser;
let activeNoticeId = null;
let activeNotice = null;
let editingNoticeId = null;
let searchTimer;

// 상세/작성 모달이 공유하는 어두운 배경 요소다.
const noticeOverlay = document.getElementById('noticeModalOverlay');

/* [공통 AJAX] 공지 API는 JSON만 주고받으며, 204 삭제 응답은 본문 없이 null로 처리한다. */
async function noticeApi(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  if (!response.ok) throw new Error((await response.text()) || '요청을 처리하지 못했습니다.');
  return response.status === 204 ? null : response.json();
}

// 제목처럼 innerHTML로 목록에 넣는 값은 HTML 특수문자를 이스케이프한다.
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  })[character]);
}

// DB의 등록 일시 중 목록·상세에 필요한 날짜 부분만 보여 준다.
function formatDate(value) { return value ? value.slice(0, 10) : '-'; }
// 화면 표시용 분기이며, 실제 CRUD 권한 검증은 NoticeService가 다시 수행한다.
function isAdmin() { return currentUser?.employeeRole === 'ADMIN'; }

// 비동기 요청의 성공/실패를 화면 이동 없이 알려 주는 공통 토스트다.
function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  document.getElementById('toast-container').append(toast);
  setTimeout(() => toast.remove(), 2500);
}

// 지정된 상세 또는 작성 모달만 보이게 하고 접근성 속성도 열린 상태로 바꾼다.
function openNoticeModal(id) {
  noticeOverlay.style.display = 'flex';
  noticeOverlay.classList.add('active');
  document.getElementById(id).style.display = 'block';
  noticeOverlay.setAttribute('aria-hidden', 'false');
}

// 모달 두 개를 모두 숨겨 다음 작업의 내용이 남지 않게 한다.
function closeNoticeModal() {
  noticeOverlay.querySelectorAll('.modal-content').forEach(modal => { modal.style.display = 'none'; });
  noticeOverlay.classList.remove('active');
  noticeOverlay.style.display = 'none';
  noticeOverlay.setAttribute('aria-hidden', 'true');
}

/*
 * [공지 목록/검색]
 * 검색어가 있으면 query string으로 전달하고, 서버 SQL은 제목과 본문을 함께 검색한다.
 * 고정 여부, 작성자, 조회수는 모두 DB에서 받은 NoticeDTO 값으로 표시한다.
 */
async function loadNotices() {
  const keyword = document.getElementById('noticeSearch').value.trim();
  const notices = await noticeApi(`/api/notices${keyword ? `?keyword=${encodeURIComponent(keyword)}` : ''}`);
  document.getElementById('noticeTableBody').innerHTML = notices.length ? notices.map(notice => `
    <tr class="clickable" data-notice-id="${notice.noticeId}">
      <td>${notice.pinned ? '<i class="fa-solid fa-thumbtack" style="color:var(--color-danger);"></i> PIN' : notice.noticeId}</td>
      <td><div style="display:flex; align-items:center; gap:0.5rem;">${notice.pinned ? '<span class="badge badge-danger">중요</span>' : ''}<strong>${escapeHtml(notice.noticeTitle)}</strong></div></td>
      <td>${escapeHtml(notice.writerName)}</td>
      <td style="font-family:'Fira Code'; font-size:0.85rem;">${formatDate(notice.createdAt)}</td>
      <td style="font-family:'Fira Code'; text-align:center;">${notice.viewCount}</td>
    </tr>`).join('') : '<tr><td colspan="5" style="text-align:center; padding:2rem; color:var(--text-muted);">등록된 공지사항이 없습니다.</td></tr>';
}

/*
 * [공지 상세]
 * GET /api/notices/{id}는 조회수를 증가시킨 뒤 최신 데이터를 돌려준다.
 * 그 값을 activeNotice에 보관해 수정 모달을 열 때 목록을 다시 조회하지 않아도 된다.
 */
async function viewNotice(noticeId) {
  try {
    const notice = await noticeApi(`/api/notices/${noticeId}`);
    activeNoticeId = notice.noticeId;
    activeNotice = notice;
    document.getElementById('mNoticeTitle').textContent = notice.noticeTitle;
    document.getElementById('mNoticeWriter').textContent = notice.writerName;
    document.getElementById('mNoticeDate').textContent = formatDate(notice.createdAt);
    document.getElementById('mNoticeContent').textContent = notice.noticeContent;
    document.getElementById('mNoticeEditBtn').style.display = isAdmin() ? 'inline-flex' : 'none';
    document.getElementById('mNoticeDeleteBtn').style.display = isAdmin() ? 'inline-flex' : 'none';
    openNoticeModal('noticeDetailModal');
    await loadNotices();
  } catch (error) { showToast('공지사항을 불러오지 못했습니다.', 'danger'); }
}

// 신규 등록은 수정 대상 번호를 비우고 모든 입력칸을 초기화한 뒤 모달을 연다.
function openCreateNoticeModal() {
  editingNoticeId = null;
  document.getElementById('noticeWriteModalTitle').textContent = '공지사항 신규 등록';
  document.getElementById('nWriteSubmitBtn').textContent = '등록하기';
  document.getElementById('nWriteTitle').value = '';
  document.getElementById('nWriteContent').value = '';
  document.getElementById('nWritePin').checked = false;
  openNoticeModal('noticeWriteModal');
  document.getElementById('nWriteTitle').focus();
}

// 상세에서 선택한 공지를 작성 폼에 채워 넣고, 제출 시 PUT으로 분기할 상태를 설정한다.
async function openEditNoticeModal() {
  if (!activeNotice) return;
  editingNoticeId = activeNotice.noticeId;
  document.getElementById('noticeWriteModalTitle').textContent = '공지사항 수정';
  document.getElementById('nWriteSubmitBtn').textContent = '수정하기';
  document.getElementById('nWriteTitle').value = activeNotice.noticeTitle;
  document.getElementById('nWriteContent').value = activeNotice.noticeContent;
  document.getElementById('nWritePin').checked = activeNotice.pinned;
  openNoticeModal('noticeWriteModal');
}

/*
 * [등록/수정 저장]
 * editingNoticeId 유무로 POST(신규)와 PUT(수정)을 나눈다.
 * 서버가 DB 저장과 관리자/입력 검증을 끝낸 뒤에만 모달을 닫고 목록을 다시 조회한다.
 */
async function submitNotice(event) {
  event.preventDefault();
  const request = { noticeTitle: document.getElementById('nWriteTitle').value, noticeContent: document.getElementById('nWriteContent').value, pinned: document.getElementById('nWritePin').checked };
  try {
    if (editingNoticeId) {
      await noticeApi(`/api/notices/${editingNoticeId}`, { method: 'PUT', body: JSON.stringify(request) });
      showToast('공지사항이 수정되었습니다.');
    } else {
      await noticeApi('/api/notices', { method: 'POST', body: JSON.stringify(request) });
      showToast('공지사항이 등록되었습니다.');
    }
    closeNoticeModal();
    activeNoticeId = null;
    activeNotice = null;
    editingNoticeId = null;
    await loadNotices();
  } catch (error) { showToast(error.message || '공지사항 저장에 실패했습니다.', 'danger'); }
}

// 삭제 전 브라우저 확인창을 띄우고, 성공한 경우에만 상세 상태와 목록을 초기화한다.
async function deleteNotice() {
  if (!activeNoticeId || !window.confirm('이 공지사항을 삭제하시겠습니까?')) return;
  try {
    await noticeApi(`/api/notices/${activeNoticeId}`, { method: 'DELETE' });
    closeNoticeModal();
    activeNoticeId = null;
    activeNotice = null;
    showToast('공지사항이 삭제되었습니다.', 'danger');
    await loadNotices();
  } catch (error) { showToast(error.message || '공지사항 삭제에 실패했습니다.', 'danger'); }
}

/*
 * [권한별 화면]
 * 로그인 사용자를 읽어 헤더를 채운다. ADMIN일 때만 작성 버튼과 관리자 메뉴를 노출한다.
 * 단, 노출 여부와 무관하게 API 저장/수정/삭제에서는 서버가 ADMIN 권한을 다시 검사한다.
 */
async function loadHeader() {
  currentUser = await noticeApi('/api/chat/me');
  document.getElementById('noticeHeaderAvatar').textContent = currentUser.employeeName.charAt(0);
  document.getElementById('noticeHeaderName').textContent = currentUser.employeeName;
  document.getElementById('noticeHeaderRole').textContent = currentUser.employeeRole === 'ADMIN' ? '관리자' : (currentUser.deptName || '직원');
  if (isAdmin()) {
    document.getElementById('btnCreateNotice').style.display = 'inline-flex';
    ['noticeAdminGroup', 'noticeAdminMenu', 'noticeAdminAttendanceMenu'].forEach(id => { document.getElementById(id).style.display = ''; });
  }
}

// 목록 행을 이벤트 위임으로 처리해 AJAX 재렌더링 후에도 상세 클릭이 계속 동작한다.
document.getElementById('noticeTableBody').addEventListener('click', event => {
  const row = event.target.closest('tr[data-notice-id]');
  if (row) viewNotice(row.dataset.noticeId);
});
// 타이핑마다 요청하지 않도록 250ms 동안 입력이 멈췄을 때만 검색한다(debounce).
document.getElementById('noticeSearch').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => loadNotices().catch(() => showToast('검색에 실패했습니다.', 'danger')), 250);
});
// 모달 버튼, 폼 제출, Escape·오버레이 닫기 이벤트를 한 곳에서 연결한다.
document.getElementById('btnCreateNotice').addEventListener('click', openCreateNoticeModal);
document.getElementById('noticeWriteForm').addEventListener('submit', submitNotice);
document.getElementById('mNoticeEditBtn').addEventListener('click', openEditNoticeModal);
document.getElementById('mNoticeDeleteBtn').addEventListener('click', deleteNotice);
['noticeDetailClose', 'noticeDetailFooterClose', 'noticeWriteClose', 'noticeWriteCancel'].forEach(id => document.getElementById(id).addEventListener('click', closeNoticeModal));
noticeOverlay.addEventListener('click', event => { if (event.target === noticeOverlay) closeNoticeModal(); });
document.addEventListener('keydown', event => { if (event.key === 'Escape') closeNoticeModal(); });

// 최초 진입에는 헤더의 권한 정보를 먼저 읽고, 그 다음 NOTICE 테이블의 목록을 렌더링한다.
window.addEventListener('DOMContentLoaded', async () => {
  try { await loadHeader(); await loadNotices(); }
  catch (error) { showToast('공지사항 데이터를 불러오지 못했습니다.', 'danger'); }
});
