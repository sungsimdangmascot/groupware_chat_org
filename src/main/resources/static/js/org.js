/*
 * [조직도 JavaScript의 역할]
 * 부서별 직원 목록 자체는 Thymeleaf가 서버에서 렌더링한다.
 * 이 파일은 로그인 사용자 헤더를 채우고, 직원 행 클릭 시 상세 정보를 AJAX로 받아 모달에 표시하는 보조 역할만 맡는다.
 */
const orgModal = document.getElementById('orgMemberModal');
const orgTableBody = document.getElementById('orgMemberTableBody');

/** 로그인한 사용자의 이름·권한을 헤더에 표시하고 관리자 메뉴를 조건부로 연다. */
async function loadOrgHeader() {
  try {
    const response = await fetch('/api/chat/me');
    if (!response.ok) return;

    const employee = await response.json();
    document.getElementById('orgHeaderAvatar').textContent = employee.employeeName.charAt(0);
    document.getElementById('orgHeaderName').textContent = employee.employeeName;
    document.getElementById('orgHeaderRole').textContent = employee.employeeRole === 'ADMIN'
      ? '관리자'
      : (employee.deptName || '직원');

    if (employee.employeeRole === 'ADMIN') {
      ['orgAdminGroup', 'orgAdminMenu', 'orgAdminAttendanceMenu'].forEach(id => {
        document.getElementById(id).style.display = '';
      });
    }
  } catch (error) {
    console.warn('조직도 헤더 정보를 불러오지 못했습니다.', error);
  }
}

/** 직원 상세 모달의 표시 상태와 접근성 속성을 함께 닫는다. */
function closeOrgMemberModal() {
  orgModal.classList.remove('active');
  orgModal.setAttribute('aria-hidden', 'true');
}

/**
 * 목록 행에는 직원 ID만 있으므로, 클릭 시 /org/member/{employeeId}에서 최신 상세 정보를 조회한다.
 * 재직 상태가 ACTIVE일 때만 조회되므로 모달의 상태 문구도 실제 DB 상태를 기준으로 표시된다.
 */
async function openOrgMemberModal(employeeId) {
  const response = await fetch(`/org/member/${employeeId}`);
  if (!response.ok) {
    alert('직원 정보를 불러오지 못했습니다.');
    return;
  }

  const employee = await response.json();
  const position = employee.positionName || employee.employeeRole;
  const department = employee.deptName || '관리자';
  document.getElementById('orgMemberModalTitle').textContent = `${employee.employeeName} ${position}`;
  document.getElementById('orgMemberAvatar').textContent = employee.employeeName.charAt(0);
  document.getElementById('orgMemberDept').textContent = `${department} · 사번 ${employee.employeeNo}`;
  document.getElementById('orgMemberPhone').textContent = employee.employeePhone || '-';
  document.getElementById('orgMemberEmail').textContent = employee.employeeEmail || '-';
  document.getElementById('orgMemberStatus').textContent = employee.employeeStatus === 'ACTIVE'
    ? '재직 중'
    : (employee.employeeStatus || '-');

  const chatButton = document.getElementById('orgMemberChatButton');
  const currentEmployeeId = Number(orgTableBody.dataset.currentEmployeeId);
  chatButton.style.display = employee.employeeId === currentEmployeeId ? 'none' : 'inline-flex';
  chatButton.href = `/chat?chatWith=${employee.employeeId}`;

  orgModal.classList.add('active');
  orgModal.setAttribute('aria-hidden', 'false');
}

// tbody 하나에 클릭 이벤트를 위임해 Thymeleaf가 그린 모든 직원 행을 동일하게 처리한다.
orgTableBody?.addEventListener('click', event => {
  const row = event.target.closest('tr[data-employee-id]');
  if (row) openOrgMemberModal(row.dataset.employeeId);
});

// 닫기 버튼·오버레이 클릭·Escape 키 모두 같은 닫기 함수를 사용한다.
document.getElementById('orgModalCloseButton')?.addEventListener('click', closeOrgMemberModal);
document.getElementById('orgModalCloseFooterButton')?.addEventListener('click', closeOrgMemberModal);
orgModal?.addEventListener('click', event => {
  if (event.target === orgModal) closeOrgMemberModal();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeOrgMemberModal();
});

// 스크립트가 body 끝에서 로드되므로 DOM을 바로 사용할 수 있으며, 헤더 정보만 비동기 조회한다.
loadOrgHeader();
