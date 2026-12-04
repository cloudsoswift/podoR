package cloudsoswift.podoR.domain.ticketing.compensation;

import cloudsoswift.podoR.config.QueuePassInterceptor;
import cloudsoswift.podoR.config.SecurityConfig;
import cloudsoswift.podoR.config.WebMvcConfig;
import cloudsoswift.podoR.domain.ticketing.compensation.PaymentCompensationService.Trigger;
import cloudsoswift.podoR.security.jwt.JwtAuthenticationFilter;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.security.oauth2.client.autoconfigure.OAuth2ClientAutoConfiguration;
import org.springframework.boot.security.oauth2.client.autoconfigure.servlet.OAuth2ClientWebSecurityAutoConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.ComponentScan;
import org.springframework.context.annotation.FilterType;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.List;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(value = AdminPaymentCompensationController.class,
        excludeFilters = @ComponentScan.Filter(type = FilterType.ASSIGNABLE_TYPE,
                classes = {SecurityConfig.class, JwtAuthenticationFilter.class,
                        WebMvcConfig.class,
                        QueuePassInterceptor.class}),
        excludeAutoConfiguration = {OAuth2ClientAutoConfiguration.class,
                OAuth2ClientWebSecurityAutoConfiguration.class})
@AutoConfigureMockMvc(addFilters = false)
class AdminPaymentCompensationControllerTest {

    @Autowired MockMvc mvc;
    @MockitoBean PaymentCompensationService service;

    static final Authentication ADMIN = new UsernamePasswordAuthenticationToken(
            100L, "t", List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));

    private static PaymentCompensation sample() {
        return PaymentCompensation.firstFailure("N-1", "pk-1", 30000, "PROVIDER_ERROR", "일시적인 오류",
                LocalDateTime.of(2026, 12, 4, 14, 2));
    }

    @Test
    void 목록은_기본_UNRESOLVED_로_조회한다() throws Exception {
        when(service.list(eq("UNRESOLVED"), any(Pageable.class))).thenReturn(new PageImpl<>(List.of(sample())));

        mvc.perform(get("/admin/payment-compensations").principal(ADMIN))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].orderNumber").value("N-1"))
                .andExpect(jsonPath("$.content[0].amount").value(30000))
                .andExpect(jsonPath("$.content[0].status").value("RETRYING"))
                .andExpect(jsonPath("$.content[0].attempts").value(1))
                .andExpect(jsonPath("$.content[0].lastErrorCode").value("PROVIDER_ERROR"))
                .andExpect(jsonPath("$.totalElements").value(1));
        verify(service).list(eq("UNRESOLVED"), any(Pageable.class));
    }

    @Test
    void 목록의_status_파라미터를_넘긴다() throws Exception {
        when(service.list(eq("ALL"), any(Pageable.class))).thenReturn(new PageImpl<>(List.of()));

        mvc.perform(get("/admin/payment-compensations").param("status", "ALL").principal(ADMIN))
                .andExpect(status().isOk());
        verify(service).list(eq("ALL"), any(Pageable.class));
    }

    @Test
    void 재시도는_관리자_seq_로_ADMIN_시도() throws Exception {
        when(service.attempt(3L, Trigger.ADMIN, 100L)).thenReturn(sample());

        mvc.perform(post("/admin/payment-compensations/3/retry").principal(ADMIN))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.orderNumber").value("N-1"));
        verify(service).attempt(3L, Trigger.ADMIN, 100L);
    }

    @Test
    void 해결처리는_메모를_넘긴다() throws Exception {
        when(service.resolveManually(3L, 100L, "콘솔에서 환불")).thenReturn(sample());

        mvc.perform(post("/admin/payment-compensations/3/resolve").principal(ADMIN)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"memo\":\"콘솔에서 환불\"}"))
                .andExpect(status().isOk());
        verify(service).resolveManually(3L, 100L, "콘솔에서 환불");
    }

    @Test
    void 해결처리는_본문이_없어도_메모_없이_처리한다() throws Exception {
        when(service.resolveManually(3L, 100L, null)).thenReturn(sample());

        mvc.perform(post("/admin/payment-compensations/3/resolve").principal(ADMIN))
                .andExpect(status().isOk());
        verify(service).resolveManually(3L, 100L, null);
    }

    @Test
    void 서비스의_409_는_409() throws Exception {
        when(service.attempt(3L, Trigger.ADMIN, 100L))
                .thenThrow(new ResponseStatusException(HttpStatus.CONFLICT, "자동 재시도가 진행 중입니다. 잠시 후 다시 확인해 주세요."));

        mvc.perform(post("/admin/payment-compensations/3/retry").principal(ADMIN))
                .andExpect(status().isConflict());
    }

    @Test
    void 잘못된_status_는_400() throws Exception {
        when(service.list(eq("foo"), any(Pageable.class)))
                .thenThrow(new ResponseStatusException(HttpStatus.BAD_REQUEST, "알 수 없는 상태입니다: foo"));

        mvc.perform(get("/admin/payment-compensations").param("status", "foo").principal(ADMIN))
                .andExpect(status().isBadRequest());
    }

    @Test
    void 메모가_500자를_넘으면_400_이고_서비스를_부르지_않는다() throws Exception {
        String memo = "m".repeat(501);

        mvc.perform(post("/admin/payment-compensations/3/resolve").principal(ADMIN)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"memo\":\"" + memo + "\"}"))
                .andExpect(status().isBadRequest());
        verify(service, never()).resolveManually(anyLong(), anyLong(), any());
    }
}
