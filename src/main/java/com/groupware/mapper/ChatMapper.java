package com.groupware.mapper;

import java.util.List;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import com.groupware.dto.ChatAttachmentDTO;
import com.groupware.dto.ChatMessageDTO;
import com.groupware.dto.ChatRoomDTO;
import com.groupware.dto.ChatRoomMemberDTO;
import com.groupware.dto.EmployeeDTO;

@Mapper
public interface ChatMapper {
    List<ChatRoomDTO> findRoomsByEmployeeId(int employeeId);

    ChatRoomDTO findRoomById(int roomId);

    List<EmployeeDTO> findRoomMembers(int roomId);

    List<ChatMessageDTO> findMessagesByRoomId(int roomId);

    List<EmployeeDTO> findActiveEmployees();

    Integer findDirectRoomId(@Param("employeeId") int employeeId, @Param("targetEmployeeId") int targetEmployeeId);

    int isRoomMember(@Param("roomId") int roomId, @Param("employeeId") int employeeId);

    int insertRoom(ChatRoomDTO room);

    int insertRoomMember(ChatRoomMemberDTO member);

    int insertMessage(ChatMessageDTO message);

    int insertAttachment(ChatAttachmentDTO attachment);

    Integer findLatestMessageId(int roomId);

    int updateLastReadMessageId(@Param("roomId") int roomId, @Param("employeeId") int employeeId,
            @Param("messageId") Integer messageId);

    int updateRoomName(@Param("roomId") int roomId, @Param("roomName") String roomName);

    ChatAttachmentDTO findAttachmentById(int attachId);
}
