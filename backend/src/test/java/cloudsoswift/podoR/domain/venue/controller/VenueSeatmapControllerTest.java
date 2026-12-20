package cloudsoswift.podoR.domain.venue.controller;

import cloudsoswift.podoR.config.QueuePassInterceptor;
import cloudsoswift.podoR.config.SecurityConfig;
import cloudsoswift.podoR.config.WebMvcConfig;
import cloudsoswift.podoR.domain.ticketing.cancel.FailedRefund;
import cloudsoswift.podoR.domain.ticketing.cancel.RefundFailedException;
import cloudsoswift.podoR.domain.ticketing.entity.TicketingOrder;
import cloudsoswift.podoR.domain.venue.dto.SeatmapCancelPreview;
import cloudsoswift.podoR.domain.venue.service.SeatmapCancelConfirmRequiredException;
import cloudsoswift.podoR.domain.venue.service.VenueSeatmapService;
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
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.time.LocalDateTime;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(value = VenueSeatmapController.class,
        excludeFilters = @ComponentScan.Filter(type = FilterType.ASSIGNABLE_TYPE,
                classes = {SecurityConfig.class, JwtAuthenticationFilter.class,
                        WebMvcConfig.class, QueuePassInterceptor.class}),
        excludeAutoConfiguration = {OAuth2ClientAutoConfiguration.class,
                OAuth2ClientWebSecurityAutoConfiguration.class})
@AutoConfigureMockMvc(addFilters = false)
class VenueSeatmapControllerTest {

    @Autowired MockMvc mvc;
    @MockitoBean VenueSeatmapService service;

    @Test
    void 취소_확인이_필요하면_409_와_미리보기() throws Exception {
        SeatmapCancelPreview preview = new SeatmapCancelPreview(3, 2, List.of(11L, 12L, 13L), List.of(
                new SeatmapCancelPreview.EventItem("E1", "공연", LocalDateTime.of(2026, 11, 1, 19, 0), 3, List.of(
                        new SeatmapCancelPreview.OrderItem("O1", "포도", List.of(
                                new SeatmapCancelPreview.SeatItem(11L, "A구역", "B", 2, "VIP", 10000)))))));
        when(service.register(eq(1L), any())).thenThrow(new SeatmapCancelConfirmRequiredException(preview));

        mvc.perform(post("/venues/1/seatmap")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"layoutJson\":\"{}\",\"seats\":[]}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("SEATMAP_CANCEL_CONFIRM_REQUIRED"))
                .andExpect(jsonPath("$.cancelSeatCount").value(3))
                .andExpect(jsonPath("$.cancelOrderCount").value(2))
                .andExpect(jsonPath("$.cancelItemSeqs[0]").value(11))
                .andExpect(jsonPath("$.cancelItemSeqs[2]").value(13))
                .andExpect(jsonPath("$.events[0].eventId").value("E1"))
                .andExpect(jsonPath("$.events[0].seatCount").value(3))
                .andExpect(jsonPath("$.events[0].orders[0].orderNumber").value("O1"))
                .andExpect(jsonPath("$.events[0].orders[0].nickname").value("포도"))
                .andExpect(jsonPath("$.events[0].orders[0].seats[0].itemSeq").value(11))
                .andExpect(jsonPath("$.events[0].orders[0].seats[0].section").value("A구역"))
                .andExpect(jsonPath("$.events[0].orders[0].seats[0].rowNumber").value("B"))
                .andExpect(jsonPath("$.events[0].orders[0].seats[0].seatNumber").value(2))
                .andExpect(jsonPath("$.events[0].orders[0].seats[0].grade").value("VIP"))
                .andExpect(jsonPath("$.events[0].orders[0].seats[0].price").value(10000));
    }

    @Test
    void 예매_취소와_겹쳐_낙관적락이_실패하면_409() throws Exception {
        when(service.register(eq(1L), any())).thenThrow(new ObjectOptimisticLockingFailureException(
                TicketingOrder.class, 1L));

        mvc.perform(post("/venues/1/seatmap")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"layoutJson\":\"{}\",\"seats\":[]}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").exists());
    }

    @Test
    void 일괄_취소_중_PG_환불이_실패하면_502_와_실패_주문_목록() throws Exception {
        when(service.register(eq(1L), any())).thenThrow(new RefundFailedException(List.of(
                FailedRefund.pg("O1", "EVT1", "PROVIDER_ERROR", "일시적인 오류입니다."),
                FailedRefund.other("O2", "EVT1", "ObjectOptimisticLockingFailureException", "m"))));

        mvc.perform(post("/venues/1/seatmap")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"layoutJson\":\"{}\",\"seats\":[]}"))
                .andExpect(status().isBadGateway())
                .andExpect(jsonPath("$.detail").value("환불에 실패한 예매가 있습니다: O1, O2"))
                .andExpect(jsonPath("$.failures[0].orderNumber").value("O1"))
                .andExpect(jsonPath("$.failures[0].eventId").value("EVT1"))
                .andExpect(jsonPath("$.failures[0].code").value("PROVIDER_ERROR"))
                .andExpect(jsonPath("$.failures[0].pgFailure").value(true))
                .andExpect(jsonPath("$.failures[1].pgFailure").value(false));
    }

    @Test
    void 일괄_취소_실패가_모두_PG_밖이면_409_와_다시_저장_안내() throws Exception {
        when(service.register(eq(1L), any())).thenThrow(new RefundFailedException(List.of(
                FailedRefund.other("O2", "EVT1", "ObjectOptimisticLockingFailureException", "m"))));

        mvc.perform(post("/venues/1/seatmap")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"layoutJson\":\"{}\",\"seats\":[]}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value(
                        "다른 요청과 동시에 처리돼 취소하지 못한 예매가 있습니다. 다시 저장해 주세요: O2"));
    }
}
