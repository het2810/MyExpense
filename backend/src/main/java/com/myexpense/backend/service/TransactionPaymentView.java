package com.myexpense.backend.service;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.myexpense.backend.dto.response.PaymentAllocationResponse;
import com.myexpense.backend.entity.PaymentMode;

/**
 * The read-time payment detail of one transaction (ADR 0029 §5.3): the custom
 * method's id and <em>current</em> name, and the current-revision allocations
 * already in contract order. Produced only by {@link TransactionPaymentReader};
 * consumed by response assembly and by the change-log field maps.
 *
 * @param paymentMethodId   non-null iff the row's mode is {@code custom}
 * @param paymentMethodName the method's current name (deleted methods still resolve)
 * @param allocations       {@code []} unless the row's mode is {@code multiple}
 */
public record TransactionPaymentView(
        UUID paymentMethodId,
        String paymentMethodName,
        List<Allocation> allocations) {

    /** One current allocation, with its method's current name when {@code custom}. */
    public record Allocation(PaymentMode paymentMode, UUID paymentMethodId, String paymentMethodName,
            BigDecimal amount) {
    }

    private static final TransactionPaymentView NONE = new TransactionPaymentView(null, null, List.of());

    /**
     * The view of a {@code cash}/{@code online} row, which references no custom
     * method and has no allocations. Only for a row whose mode is known to be
     * built-in — every other caller asks {@link TransactionPaymentReader}.
     */
    public static TransactionPaymentView builtIn() {
        return NONE;
    }

    /** {@code TransactionResponse.paymentAllocations}. */
    public List<PaymentAllocationResponse> allocationResponses() {
        List<PaymentAllocationResponse> responses = new ArrayList<>(allocations.size());
        for (Allocation allocation : allocations) {
            responses.add(new PaymentAllocationResponse(allocation.paymentMode().getValue(),
                    allocation.paymentMethodId(), allocation.paymentMethodName(), allocation.amount()));
        }
        return responses;
    }

    /**
     * The change-log value of {@code paymentAllocations}: the whole array as one
     * value, each element {@code {paymentMode, paymentMethodId,
     * paymentMethodName, amount}} in §5.3 order (ADR 0029 §5.6, the
     * {@code categoryCaps} precedent).
     */
    public List<Map<String, Object>> allocationLogValues() {
        List<Map<String, Object>> values = new ArrayList<>(allocations.size());
        for (Allocation allocation : allocations) {
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("paymentMode", allocation.paymentMode().getValue());
            entry.put("paymentMethodId", allocation.paymentMethodId());
            entry.put("paymentMethodName", allocation.paymentMethodName());
            entry.put("amount", allocation.amount());
            values.add(entry);
        }
        return values;
    }
}
