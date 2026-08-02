package com.myexpense.backend.dto.response;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class TransactionDetailResponseTest {

    @Test
    void detailIsTheFlatTransactionPlusReceiptSignedUrl() {
        UUID id = UUID.randomUUID();
        TransactionResponse base = new TransactionResponse(
                id, null, "Lunch", null, null, null, null, null, null,
                null, "12:30", null, "expense", "personal", null, "cash", null, null,
                List.of(), null, null, "myexpense/receipts/u/r", 1, null, null, null);

        JsonMapper mapper = JsonMapper.builder().build();
        JsonNode json = mapper.readTree(mapper.writeValueAsString(
                new TransactionDetailResponse(base, "https://example.test/signed")));

        assertEquals(id.toString(), json.get("id").asString());
        assertEquals("myexpense/receipts/u/r", json.get("receiptPublicId").asString());
        assertEquals("https://example.test/signed", json.get("receiptSignedUrl").asString());
        assertFalse(json.has("transaction"), "the base must be flattened, not nested");

        JsonNode none = mapper.readTree(mapper.writeValueAsString(new TransactionDetailResponse(base, null)));
        assertTrue(none.has("receiptSignedUrl") && none.get("receiptSignedUrl").isNull());
    }
}
