/*
 * [채팅 화면 상태]
 * 서버(DB)에서 읽어 온 값만 이 변수들에 보관한다. 브라우저 저장소나 가짜 데이터는 사용하지 않는다.
 * currentRoom/currentMessages는 현재 열어 둔 방을 다시 그리기 위한 화면 상태이고,
 * chatRooms/chatEmployees는 목록과 대화 상대 선택 모달을 그리기 위한 원본 목록이다.
 */
let currentUser;
let chatRooms = [];
let chatEmployees = [];
let currentRoom;
let currentMessages = [];
let activeChatFilter = 'all';
let chatSearchQuery = '';
let newChatViewDept = 'all';
let inviteViewDept = 'all';
let newChatSelectedUserIds = new Set();
let inviteSelectedUserIds = new Set();
let roomSubscription;
// 한글 IME 조합 중 Enter가 전송되는 것을 막기 위한 상태값이다.
let inputComposing = false;

/*
 * [실시간 연결]
 * 메시지 본문 저장은 STOMP로 /app/chat/{roomId}에 보내고,
 * 서버가 DB 저장을 끝낸 뒤 /topic/room/{roomId} 구독자 모두에게 결과를 다시 방송한다.
 * SockJS는 WebSocket을 쓸 수 없는 환경에서는 대체 전송 방식을 제공한다.
 */
const stompClient = new StompJs.Client({
  reconnectDelay: 3000,
  webSocketFactory: () => new SockJS('/ws-stomp')
});

// 재연결을 포함해 연결이 성공하면 현재 보고 있던 방만 다시 구독한다.
stompClient.onConnect = () => {
  if (currentRoom) subscribeRoom(currentRoom.roomId);
};

stompClient.onStompError = () => showToast('실시간 채팅 연결에 문제가 발생했습니다.', 'danger');

stompClient.onWebSocketError = () => showToast('실시간 채팅 서버와 연결하지 못했습니다.', 'danger');

/*
 * [공통 AJAX 함수]
 * 화면의 목록 조회·방 생성·읽음 처리처럼 요청/응답이 필요한 작업은 fetch로 비동기 처리한다.
 * FormData(파일 업로드)는 브라우저가 boundary를 붙여야 하므로 Content-Type을 직접 지정하지 않는다.
 */
async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(options.headers || {})
    }
  });
  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || '요청을 처리하지 못했습니다.');
  }
  if (response.status === 204) return null;
  return response.json();
}

// DB나 사용자가 입력한 문자열을 innerHTML에 넣기 전 HTML 특수문자를 이스케이프해 화면 깨짐과 XSS를 막는다.
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  })[char]);
}

// DB의 yyyy-MM-dd HH:mm:ss 문자열을 채팅 말풍선용 "오전/오후 시:분"으로 바꾼다.
function formatChatTime(value) {
  if (!value) return '';
  const date = new Date(value.replace(' ', 'T'));
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' }).format(date);
}

// 메시지 날짜가 바뀌는 지점에 넣을 날짜 구분선 형식이다.
function formatChatDate(value) {
  const date = new Date(`${value}T00:00:00`);
  return new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }).format(date);
}

// 서버가 계산한 미열람 인원 수가 0이면 읽음, 아니면 그 수를 카카오톡처럼 표시한다.
function formatReadStatus(message) {
  const unreadMemberCount = Number(message.unreadMemberCount || 0);
  return unreadMemberCount === 0 ? '읽음' : String(unreadMemberCount);
}

// 1:1(DM) 방에서 현재 로그인 사용자가 아닌 상대방을 찾아 제목·프로필에 사용한다.
function getOtherMember(room) {
  return room.members?.find(member => member.employeeId !== currentUser.employeeId);
}

// 그룹방은 저장된 방 이름, 개인방은 상대방 이름과 직급을 제목으로 만든다.
function getRoomTitle(room) {
  if (room.roomType === 'GROUP') return `${room.roomName || '그룹 채팅'} (${room.members?.length || 0})`;
  const other = getOtherMember(room);
  return other ? `${other.employeeName} ${other.positionName || ''}`.trim() : '개인 채팅';
}

/* [방 목록 필터] 전체/개인/그룹 탭은 서버를 다시 조회하지 않고 이미 받아 둔 chatRooms를 다시 렌더링한다. */
function switchChatFilter(type) {
  activeChatFilter = type;
  document.querySelectorAll('.chat-filter-tab').forEach(tab => tab.classList.remove('active'));
  document.getElementById(`chatFilter-${type}`)?.classList.add('active');
  renderChatRoomList();
}

// 검색어도 화면 상태로만 갱신한 뒤 목록을 다시 그린다.
function searchChatRooms(value) {
  chatSearchQuery = value.trim().toLowerCase();
  renderChatRoomList();
}

/*
 * [방 목록 렌더링]
 * 목록에서 미읽음 수는 CHAT_ROOM_MEMBER.LAST_READ_MESSAGE_ID를 기준으로 서버 SQL이 계산한 unreadCount다.
 * 따라서 여기서는 DB 값을 표시만 하고, 읽음 수를 프론트에서 임의로 계산하지 않는다.
 */
function renderChatRoomList() {
  let rooms = chatRooms.filter(room => activeChatFilter === 'all'
    || (activeChatFilter === 'dm' && room.roomType === 'DM')
    || (activeChatFilter === 'group' && room.roomType === 'GROUP'));
  if (chatSearchQuery) rooms = rooms.filter(room => getRoomTitle(room).toLowerCase().includes(chatSearchQuery));

  const roomList = document.getElementById('chatRoomList');
  roomList.innerHTML = rooms.length ? rooms.map(room => {
    const isGroup = room.roomType === 'GROUP';
    const other = getOtherMember(room);
    const avatar = isGroup ? '그' : (other?.employeeName || '?').charAt(0);
    const preview = room.lastMessageType === 'FILE' ? '[파일]' : (room.lastMessage || '대화를 시작해보세요');
    return `<div class="chat-room-item ${currentRoom?.roomId === room.roomId ? 'active' : ''}" onclick="openChatRoom(${room.roomId})">
      <div class="chat-room-avatar ${isGroup ? 'group' : ''}">${escapeHtml(avatar)}</div>
      <div class="chat-room-info">
        <div class="chat-room-name-row"><span class="chat-room-name">${escapeHtml(getRoomTitle(room))}</span><span class="chat-room-time">${formatChatTime(room.lastSentAt)}</span></div>
        <div class="chat-room-preview-row"><span class="chat-room-preview">${escapeHtml(preview)}</span>${room.unreadCount > 0 ? `<span class="chat-room-unread">${room.unreadCount}</span>` : ''}</div>
      </div>
    </div>`;
  }).join('') : '<div style="text-align:center; color:var(--text-muted); padding:2rem; font-size:0.85rem;">대화방이 없습니다.</div>';
}

/*
 * [대화방 열기]
 * 방 정보와 메시지는 서로 독립적인 GET 요청이므로 Promise.all로 동시에 가져온다.
 * 화면을 그린 다음 해당 방만 WebSocket 구독하고, 마지막으로 읽음 위치를 서버에 기록한다.
 */
async function openChatRoom(roomId) {
  try {
    const [room, messages] = await Promise.all([
      api(`/api/chat/rooms/${roomId}`),
      api(`/api/chat/rooms/${roomId}/messages`)
    ]);
    currentRoom = room;
    currentMessages = messages;
    renderChatRoomList();
    renderChatThreadHeader();
    renderChatMessages();
    subscribeRoom(roomId);
    document.getElementById('chatMessageInput').focus();
    await markRoomAsRead(roomId);
  } catch (error) {
    showToast('대화방을 불러오지 못했습니다.', 'danger');
  }
}

/* [대화방 상단] 그룹방에서만 프로필 영역을 방 이름 변경 버튼처럼 활성화한다. */
function renderChatThreadHeader() {
  const isGroup = currentRoom.roomType === 'GROUP';
  const other = getOtherMember(currentRoom);
  const avatar = isGroup ? '그' : (other?.employeeName || '?').charAt(0);
  const avatarEl = document.getElementById('chatThreadAvatar');
  avatarEl.textContent = avatar;
  avatarEl.className = `chat-room-avatar ${isGroup ? 'group' : ''}`;

  const nameEl = document.getElementById('chatThreadName');
  nameEl.textContent = getRoomTitle(currentRoom);
  const profileEl = document.getElementById('chatThreadProfile');
  profileEl.classList.toggle('clickable', isGroup);
  profileEl.tabIndex = isGroup ? 0 : -1;
  profileEl.title = isGroup ? '클릭하여 대화방 이름 변경' : '';
  profileEl.onclick = isGroup ? openRenameChatModal : null;
  profileEl.onkeydown = isGroup ? event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openRenameChatModal();
    }
  } : null;
  document.getElementById('chatThreadStatus').textContent = isGroup
    ? `참여자 ${currentRoom.members.length}명`
    : `${other?.deptName || ''}${other?.positionName ? ` · ${other.positionName}` : ''}`;
  document.getElementById('chatInviteBtn').style.display = currentRoom ? '' : 'none';
}

/*
 * [메시지 렌더링]
 * 날짜가 달라지는 첫 메시지 앞에는 중앙 날짜 구분선을 넣는다.
 * SYSTEM 메시지는 일반 말풍선이 아니라 중앙 안내문으로, FILE 메시지는 다운로드 링크로 표현한다.
 * 내 메시지의 unreadMemberCount는 시간 바로 위에 읽음/미읽음 인원으로 표시한다.
 */
function renderChatMessages() {
  const container = document.getElementById('chatMessageList');
  let previousDate = '';
  container.innerHTML = currentMessages.map(message => {
    const date = (message.sentAt || '').slice(0, 10);
    const divider = date && date !== previousDate ? `<div class="chat-date-divider"><span>${formatChatDate(date)}</span></div>` : '';
    previousDate = date;
    if (message.messageType === 'SYSTEM') return `${divider}<div class="chat-system-message">${escapeHtml(message.content)}</div>`;

    const mine = message.senderId === currentUser.employeeId;
    const file = message.messageType === 'FILE';
    const bubble = file
      ? `<a class="chat-bubble-file" href="/api/chat/attachments/${message.attachId}"><i class="fa-solid fa-file-arrow-down" style="color:var(--color-primary);"></i><div><div style="font-weight:600;">${escapeHtml(message.fileName)}</div><div style="color:var(--text-muted); font-size:0.75rem;">${formatFileSize(message.fileSize)}</div></div></a>`
      : `<div class="chat-bubble">${escapeHtml(message.content)}</div>`;
    const readStatus = mine ? `<span class="chat-read-status ${message.unreadMemberCount > 0 ? 'unread' : ''}">${formatReadStatus(message)}</span>` : '';
    return `${divider}<div class="chat-row ${mine ? 'out' : 'in'}">
      <div class="chat-room-avatar">${escapeHtml((message.senderName || '?').charAt(0))}</div>
      <div class="chat-bubble-col">
        ${mine ? '' : `<span class="chat-sender-name">${escapeHtml(message.senderName)} ${escapeHtml(message.senderPositionName || '')}</span>`}
        <div class="chat-bubble-meta">${bubble}<span class="chat-message-status">${readStatus}<span class="chat-bubble-time">${formatChatTime(message.sentAt)}</span></span></div>
      </div>
    </div>`;
  }).join('') || '<div style="margin:auto; color:var(--text-muted);">첫 메시지를 보내보세요.</div>';
  container.scrollTop = container.scrollHeight;
}

// 첨부파일 DB의 byte 크기를 사람이 읽기 쉬운 KB/MB 문자열로 바꾼다.
function formatFileSize(bytes) {
  if (!bytes) return '0 KB';
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/*
 * [읽음 처리]
 * 현재 방의 가장 최신 메시지 ID를 CHAT_ROOM_MEMBER.LAST_READ_MESSAGE_ID에 기록한다.
 * 서버는 READ_STATUS 이벤트를 방송하므로 다른 참여자 화면의 미읽음 숫자도 갱신된다.
 */
async function markRoomAsRead(roomId) {
  try {
    await api(`/api/chat/rooms/${roomId}/read`, { method: 'POST' });
    await loadRooms();
  } catch (error) {
    console.warn(error);
  }
}

/*
 * [방별 WebSocket 구독]
 * 방을 바꿀 때 기존 구독을 해제해 이전 방 이벤트가 현재 화면에 섞이지 않도록 한다.
 * 메시지 이벤트는 현재 방이면 즉시 추가 렌더링하고, 다른 방이면 방 목록만 새로 읽어 온다.
 */
function subscribeRoom(roomId) {
  if (!stompClient.connected) return;
  roomSubscription?.unsubscribe();
  roomSubscription = stompClient.subscribe(`/topic/room/${roomId}`, async frame => {
    const message = JSON.parse(frame.body);
    if (message.eventType === 'READ_STATUS') {
      if (currentRoom?.roomId === message.roomId) {
        currentMessages = await api(`/api/chat/rooms/${message.roomId}/messages`);
        renderChatMessages();
      }
      return;
    }
    if (currentRoom?.roomId === message.roomId && !currentMessages.some(item => item.messageId === message.messageId)) {
      currentMessages.push(message);
      renderChatMessages();
      await markRoomAsRead(message.roomId);
    } else {
      await loadRooms();
    }
  });
}

/*
 * [텍스트 전송]
 * 이 함수는 DB INSERT를 직접 하지 않는다. STOMP로 서버에 전달하고,
 * 서버가 저장한 메시지를 다시 방송했을 때만 화면 목록에 반영한다.
 */
function sendChatMessage(event) {
  event.preventDefault();
  if (inputComposing || !currentRoom || !stompClient.connected) return;
  const input = document.getElementById('chatMessageInput');
  const content = input.value.trim();
  if (!content) return;
  stompClient.publish({ destination: `/app/chat/${currentRoom.roomId}`, body: JSON.stringify({ content }) });
  input.value = '';
}

/* [파일 전송] multipart/form-data AJAX로 파일을 올리면 서버가 메시지 행과 첨부파일 행을 함께 저장한다. */
async function handleChatFileSelect(input) {
  const file = input.files?.[0];
  if (!file || !currentRoom) return;
  const formData = new FormData();
  formData.append('file', file);
  try {
    await api(`/api/chat/rooms/${currentRoom.roomId}/attachments`, { method: 'POST', body: formData });
  } catch (error) {
    showToast('파일 업로드에 실패했습니다.', 'danger');
  } finally {
    input.value = '';
  }
}

// 개인방은 이름을 바꾸지 못하므로 GROUP 방일 때만 이름 변경 모달을 연다.
function openRenameChatModal() {
  if (!currentRoom || currentRoom.roomType !== 'GROUP') return;
  const input = document.getElementById('renameChatRoomInput');
  input.value = currentRoom.roomName || '';
  openModal('modal-rename-chat');
  setTimeout(() => {
    input.focus();
    input.select();
  }, 0);
}

// 유효한 그룹방 이름을 API에 저장한 뒤 목록과 상단 제목을 함께 갱신한다.
async function saveRenameChatRoom() {
  if (!currentRoom || currentRoom.roomType !== 'GROUP') return;
  const input = document.getElementById('renameChatRoomInput');
  const roomName = input.value.trim();
  if (!roomName) return showToast('대화방 이름을 입력해주세요.', 'danger');
  try {
    currentRoom = await api(`/api/chat/rooms/${currentRoom.roomId}/name`, {
      method: 'POST', body: JSON.stringify({ roomName })
    });
    closeModal();
    await loadRooms();
    renderChatThreadHeader();
  } catch (error) {
    showToast('대화방 이름을 변경하지 못했습니다.', 'danger');
  }
}

/* [새 대화] 기존 대화 상대 선택값을 초기화해 새 방 생성 모달을 연다. */
function openNewChatModal() {
  newChatViewDept = 'all';
  newChatSelectedUserIds = new Set();
  renderPicker('new');
  openModal('modal-new-chat');
}

/*
 * [대화 상대 초대]
 * 기존 방의 참여자를 수정하지 않는다. 선택한 직원과 기존 참여자로 새 GROUP 방을 만드는 흐름이다.
 */
function openInviteChatModal() {
  if (!currentRoom) return;
  inviteViewDept = 'all';
  inviteSelectedUserIds = new Set();
  renderPicker('invite');
  openModal('modal-invite-chat');
}

// 활성 직원 목록에서 중복 없는 부서명을 뽑아 모달 왼쪽 부서 필터를 만든다.
function getDepartments() {
  return [...new Set(chatEmployees.map(employee => employee.deptName).filter(Boolean))];
}

/*
 * [직원 선택 모달 렌더링]
 * new는 새 대화 상대, invite는 새 그룹방에 추가할 상대를 의미한다.
 * 이미 방에 있는 직원과 본인은 체크할 수 없게 표시해 잘못된 요청을 미리 막는다.
 */
function renderPicker(type) {
  const isNew = type === 'new';
  const selectedDept = isNew ? newChatViewDept : inviteViewDept;
  const selectedIds = isNew ? newChatSelectedUserIds : inviteSelectedUserIds;
  const treeId = isNew ? 'newChatDeptTree' : 'inviteChatDeptTree';
  const tableId = isNew ? 'newChatMemberTableBody' : 'inviteChatMemberTableBody';
  const existingIds = new Set(currentRoom?.members?.map(member => member.employeeId) || []);
  const candidates = chatEmployees.filter(employee => isNew ? employee.employeeId !== currentUser.employeeId : true)
    .filter(employee => selectedDept === 'all' || employee.deptName === selectedDept);

  document.getElementById(treeId).innerHTML = `<li><a class="org-node ${selectedDept === 'all' ? 'active' : ''}" onclick="filterPicker('${type}', 'all')"><i class="fa-solid fa-building"></i> 전체보기</a></li>`
    + getDepartments().map(dept => `<li style="margin-left:0.75rem;"><a class="org-node ${selectedDept === dept ? 'active' : ''}" onclick="filterPicker('${type}', '${escapeHtml(dept)}')">${escapeHtml(dept)}</a></li>`).join('');
  document.getElementById(tableId).innerHTML = candidates.length ? candidates.map(employee => {
    const alreadyJoined = !isNew && existingIds.has(employee.employeeId);
    const status = employee.employeeId === currentUser.employeeId ? '본인' : (alreadyJoined ? '이미 참여 중' : '재직 중');
    return `<tr>
    <td style="text-align:center;"><input type="checkbox" ${alreadyJoined ? 'checked disabled' : (selectedIds.has(employee.employeeId) ? 'checked' : '')} onchange="togglePicker('${type}', ${employee.employeeId}, this.checked)"></td>
    <td><strong>${escapeHtml(employee.employeeName)}</strong></td>
    <td>${escapeHtml(employee.deptName || '-')}</td>
    <td><span class="badge badge-primary">${escapeHtml(employee.positionName || '-')}</span></td>
    <td><span class="badge ${alreadyJoined || employee.employeeId === currentUser.employeeId ? 'badge-secondary' : 'badge-success'}">${status}</span></td>
  </tr>`;
  }).join('') : '<tr><td colspan="5" style="text-align:center; padding:1.5rem; color:var(--text-muted);">해당 직원이 없습니다.</td></tr>';
}

// 선택한 부서만 보이도록 화면 상태를 바꾸고 해당 모달 표를 다시 그린다.
function filterPicker(type, dept) {
  if (type === 'new') newChatViewDept = dept;
  else inviteViewDept = dept;
  renderPicker(type);
}

// 체크박스 선택 결과는 Set으로 보관해 중복 선택을 막고 API 요청 시 배열로 변환한다.
function togglePicker(type, employeeId, checked) {
  const selectedIds = type === 'new' ? newChatSelectedUserIds : inviteSelectedUserIds;
  if (checked) selectedIds.add(employeeId);
  else selectedIds.delete(employeeId);
}

/* [새 방 생성] 선택 인원을 서버에 보내며, 1명은 기존/새 DM, 2명 이상은 GROUP 방으로 처리된다. */
async function confirmNewChat() {
  if (!newChatSelectedUserIds.size) return showToast('대화 상대를 한 명 이상 선택해주세요.', 'danger');
  try {
    const room = await api('/api/chat/rooms', { method: 'POST', body: JSON.stringify({ employeeIds: [...newChatSelectedUserIds] }) });
    closeModal();
    await loadRooms();
    await openChatRoom(room.roomId);
  } catch (error) {
    showToast('대화방을 만들지 못했습니다.', 'danger');
  }
}

/* [초대 확정] 원래 방은 유지하고 서버가 반환한 새 그룹방으로 바로 이동한다. */
async function confirmInviteChat() {
  if (!inviteSelectedUserIds.size) return showToast('초대할 사원을 한 명 이상 선택해주세요.', 'danger');
  try {
    const room = await api(`/api/chat/rooms/${currentRoom.roomId}/invite`, {
      method: 'POST', body: JSON.stringify({ employeeIds: [...inviteSelectedUserIds] })
    });
    closeModal();
    await loadRooms();
    await openChatRoom(room.roomId);
  } catch (error) {
    showToast('새 그룹 대화방을 만들지 못했습니다.', 'danger');
  }
}

function filterNewChatDept(dept) { filterPicker('new', dept); }
function toggleNewChatUser(employeeId, checked) { togglePicker('new', Number(employeeId), checked); }
function filterInviteDept(dept) { filterPicker('invite', dept); }
function toggleInviteUser(employeeId, checked) { togglePicker('invite', Number(employeeId), checked); }

// 채팅 페이지에서 공통으로 사용하는 오버레이와 지정 모달을 연다.
function openModal(id) {
  const overlay = document.getElementById('modalOverlay');
  overlay.style.display = 'flex';
  overlay.classList.add('active');
  document.getElementById(id).style.display = 'block';
}

// 열려 있는 모든 채팅 모달을 닫아 다음 모달의 내용이 겹치지 않게 한다.
function closeModal() {
  const overlay = document.getElementById('modalOverlay');
  document.querySelectorAll('#modalOverlay .modal-content').forEach(modal => { modal.style.display = 'none'; });
  overlay.classList.remove('active');
  overlay.style.display = 'none';
}

// 서버 오류나 성공 결과를 페이지 이동 없이 짧게 알려 주는 공통 알림이다.
function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  document.getElementById('toast-container').append(toast);
  setTimeout(() => toast.remove(), 2500);
}

// 현재 로그인 사용자가 참여한 방 목록을 DB에서 다시 가져온 뒤 필터/검색 상태에 맞춰 그린다.
async function loadRooms() {
  chatRooms = await api('/api/chat/rooms');
  renderChatRoomList();
}

// 로그인 사용자 정보를 상단 헤더에 반영한다. 실제 권한 판단은 서버 Security/Service에서 한 번 더 한다.
function updateHeader() {
  document.getElementById('headerAvatar').textContent = currentUser.employeeName.charAt(0);
  document.getElementById('headerName').textContent = currentUser.employeeName;
  document.getElementById('headerDept').textContent = currentUser.employeeRole === 'ADMIN' ? '관리자' : '직원';
}

// 인라인 onclick에서 사용하는 내부 메뉴 이동 보조 함수다.
function navigateTo(page) {
  window.location.href = page === 'chat' ? '/chat' : `/${page}`;
}

// Spring Security 로그아웃 엔드포인트는 POST이므로 동적으로 form을 만들어 전송한다.
function doLogout() {
  const form = document.createElement('form');
  form.method = 'post';
  form.action = '/logout';
  document.body.append(form);
  form.submit();
}

/*
 * [초기 진입 순서]
 * 1) 로그인 사용자와 활성 직원을 병렬 조회  2) 방 목록 조회  3) IME/입력 이벤트 등록
 * 4) WebSocket 연결  5) 조직도에서 chatWith로 넘어온 경우 해당 개인방을 열고, 아니면 첫 방을 연다.
 */
window.addEventListener('DOMContentLoaded', async () => {
  try {
    [currentUser, chatEmployees] = await Promise.all([api('/api/chat/me'), api('/api/chat/employees')]);
    updateHeader();
    await loadRooms();
    const input = document.getElementById('chatMessageInput');
    input.addEventListener('compositionstart', () => { inputComposing = true; });
    input.addEventListener('compositionend', () => { inputComposing = false; });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && (event.isComposing || event.keyCode === 229)) event.preventDefault();
    });
    stompClient.activate();

    const chatWith = Number(new URLSearchParams(window.location.search).get('chatWith'));
    if (chatWith) {
      const room = await api('/api/chat/rooms', { method: 'POST', body: JSON.stringify({ employeeIds: [chatWith] }) });
      await loadRooms();
      await openChatRoom(room.roomId);
    } else if (chatRooms.length) {
      await openChatRoom(chatRooms[0].roomId);
    } else {
      document.getElementById('chatMessageList').innerHTML = '<div style="margin:auto; color:var(--text-muted);">새 대화를 시작해보세요.</div>';
      document.getElementById('chatInviteBtn').style.display = 'none';
    }
  } catch (error) {
    showToast('채팅 데이터를 불러오지 못했습니다. DB 연결 상태를 확인해주세요.', 'danger');
  }
});
