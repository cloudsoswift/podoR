package cloudsoswift.podoR.domain.event.controller;

import cloudsoswift.podoR.config.QueuePassInterceptor;
import cloudsoswift.podoR.config.SecurityConfig;
import cloudsoswift.podoR.config.WebMvcConfig;
import cloudsoswift.podoR.domain.event.dto.SeatKey;
import cloudsoswift.podoR.domain.event.service.BookedSeatRemovalException;
import cloudsoswift.podoR.domain.event.service.EventSeatPlanService;
import cloudsoswift.podoR.security.jwt.JwtAuthenticationFilter;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.security.oauth2.client.autoconfigure.OAuth2ClientAutoConfiguration;
import org.springframework.boot.security.oauth2.client.autoconfigure.servlet.OAuth2ClientWebSecurityAutoConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.ComponentScan;
import org.springframework.context.annotation.FilterType;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(value = EventSeatPlanController.class,
        excludeFilters = @ComponentScan.Filter(type = FilterType.ASSIGNABLE_TYPE,
                classes = {SecurityConfig.class, JwtAuthenticationFilter.class,
                        WebMvcConfig.class, QueuePassInterceptor.class}),
        excludeAutoConfiguration = {OAuth2ClientAutoConfiguration.class,
                OAuth2ClientWebSecurityAutoConfiguration.class})
@AutoConfigureMockMvc(addFilters = false)
class EventSeatPlanControllerTest {

    @Autowired MockMvc mvc;
    @MockitoBean EventSeatPlanService service;

    @Test
    void 예매된_좌석을_미판매로_바꾸면_409_와_좌석_목록() throws Exception {
        doThrow(new BookedSeatRemovalException(List.of(new SeatKey("A구역", "B", 2), new SeatKey("A구역", "B", 3))))
                .when(service).savePlan(eq("E1"), any());

        mvc.perform(put("/events/E1/seat-plan")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"grades\":[],\"seats\":[]}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value("예매된 좌석 2석은 미판매로 바꿀 수 없습니다."))
                .andExpect(jsonPath("$.code").value("SEAT_PLAN_BOOKED_SEATS"))
                .andExpect(jsonPath("$.seats.length()").value(2))
                .andExpect(jsonPath("$.seats[0].section").value("A구역"))
                .andExpect(jsonPath("$.seats[0].rowNumber").value("B"))
                .andExpect(jsonPath("$.seats[0].seatNumber").value(2));
    }
}
