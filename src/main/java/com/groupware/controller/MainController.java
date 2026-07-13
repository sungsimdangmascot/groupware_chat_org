package com.groupware.controller;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseBody;
import org.springframework.web.server.ResponseStatusException;

import com.groupware.dto.DepartmentDTO;
import com.groupware.dto.EmployeeDTO;
import com.groupware.mapper.EmployeeMapper;
import com.groupware.security.CustomUserDetails;

import lombok.RequiredArgsConstructor;

@Controller
@RequiredArgsConstructor
public class MainController {

    private final EmployeeMapper employeeMapper;

    // 로그인 성공 시 SecurityConfig의 defaultSuccessUrl("/main")이 이동시키는 곳.
    // 지금은 로그인 흐름 확인용으로 화면만 띄우고, 대시보드 데이터(공지·결재 요약 등)는
    // 대시보드 기능 작업할 때 채운다.
    @GetMapping({ "/main", "/main.html" })
    public String main() {
        return "main";
    }

    /** 실시간 채팅 화면. 실제 방/메시지 데이터는 chat.js가 /api/chat에서 비동기로 불러온다. */
    @GetMapping({ "/chat", "/chat.html" })
    public String chat() {
        return "chat/chat";
    }

    /** 공지사항 화면. 목록·검색·CRUD 데이터는 notice.js와 /api/notices가 담당한다. */
    @GetMapping({ "/notice", "/notice.html" })
    public String notice() {
        return "notice/notice";
    }

    /**
     * 조직도는 화면 첫 진입 시 서버 렌더링한다.
     * deptId가 없으면 전체 재직자, 있으면 해당 부서 재직자만 조회해 Thymeleaf model에 넣는다.
     */
    @GetMapping({ "/org", "/org.html" })
    public String org(@RequestParam(required = false) Integer deptId, @AuthenticationPrincipal CustomUserDetails user, Model model) {
        List<DepartmentDTO> departments = employeeMapper.findDepartments();
        model.addAttribute("departments", departments);
        model.addAttribute("employees", employeeMapper.findActiveEmployeesByDepartment(deptId));
        model.addAttribute("selectedDeptId", deptId);
        model.addAttribute("selectedDeptName", departments.stream()
                .filter(department -> department.getDeptId() == (deptId == null ? -1 : deptId)).map(DepartmentDTO::getDeptName)
                .findFirst().orElse(null));
        model.addAttribute("currentEmployeeId", user.getEmployeeDTO().getEmployeeId());
        return "org/org";
    }

    /** 직원 행 클릭 모달용 JSON API. 퇴사·정지 직원은 조회 결과에서 제외한다. */
    @GetMapping("/org/member/{employeeId}")
    @ResponseBody
    public EmployeeDTO orgMember(@PathVariable int employeeId) {
        EmployeeDTO employee = employeeMapper.findActiveEmployeeById(employeeId);
        if (employee == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "직원을 찾을 수 없습니다.");
        }
        return employee;
    }

}
