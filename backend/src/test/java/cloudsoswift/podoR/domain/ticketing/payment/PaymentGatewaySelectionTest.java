package cloudsoswift.podoR.domain.ticketing.payment;

import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;

import static org.assertj.core.api.Assertions.assertThat;

/** payment.gateway 값에 따라 PG 구현 빈이 하나만 뜨는지 확인한다(조건부 빈). */
class PaymentGatewaySelectionTest {

    @Configuration
    @EnableConfigurationProperties(PaymentProperties.class)
    @Import({MockPaymentGateway.class, TossPaymentGateway.class})
    static class Config {
    }

    private final ApplicationContextRunner runner = new ApplicationContextRunner().withUserConfiguration(Config.class);

    @Test
    void 설정이_없으면_mock() {
        runner.run(ctx -> {
            assertThat(ctx).hasSingleBean(PaymentGateway.class);
            assertThat(ctx.getBean(PaymentGateway.class)).isInstanceOf(MockPaymentGateway.class);
        });
    }

    @Test
    void toss_면_토스_게이트웨이만() {
        runner.withPropertyValues("payment.gateway=toss", "payment.toss.secret-key=test_gsk_x")
                .run(ctx -> {
                    assertThat(ctx).hasSingleBean(PaymentGateway.class);
                    assertThat(ctx.getBean(PaymentGateway.class)).isInstanceOf(TossPaymentGateway.class);
                });
    }

    @Test
    void toss_인데_시크릿키가_없으면_기동_실패() {
        runner.withPropertyValues("payment.gateway=toss")
                .run(ctx -> assertThat(ctx).hasFailed());
    }
}
