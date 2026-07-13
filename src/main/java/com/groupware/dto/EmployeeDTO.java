package com.groupware.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;

import lombok.Data;

@Data
public class EmployeeDTO {
	private int employeeId;
	private String employeeNo; 		// 사번(로그인 ID 겸용)
	@JsonIgnore
	private String employeePwd;
	private String employeeName;
	private int deptId;
	private int positionId;
	private String employeeRole;	// EMPLOYEE / ADMIN
	private String employeePhone;
	private String employeeEmail;
	private String profileImg;
	private String employeeStatus;	// ACTIVE / SUSPENDED
	private String hireDate;
	private String createdAt;
	private String deptName;
	private String positionName;

	public String getEmployeeNo() {
		return employeeNo;
	}

	@JsonIgnore
	public String getEmployeePwd() {
		return employeePwd;
	}

	public String getEmployeeRole() {
		return employeeRole;
	}

	public String getEmployeeStatus() {
		return employeeStatus;
	}
}
