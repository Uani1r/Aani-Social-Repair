package com.aani.social;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

import java.nio.charset.StandardCharsets;
import java.util.Base64;

/** اختبارات JWT الصارمة لجلسة Android الأصلية (بلا جهاز ولا Keystore). */
public class AaniSupabaseTokenTest {
    private static final String SUBJECT_A = "a0000000-0000-0000-0000-00000000000a";
    private static final String SUBJECT_B = "b0000000-0000-0000-0000-00000000000b";

    private static String base64Url(String text) {
        return Base64.getUrlEncoder()
            .withoutPadding()
            .encodeToString(text.getBytes(StandardCharsets.UTF_8));
    }

    private static String token(String headerJson, String payloadJson, String signature) {
        return base64Url(headerJson) + "." + base64Url(payloadJson) + "." + signature;
    }

    private static String tokenForSubject(String subject) {
        return token("{\"alg\":\"HS256\",\"typ\":\"JWT\"}", "{\"sub\":\"" + subject + "\"}", "signature");
    }

    @Test
    public void acceptsValidThreePartTokenWithMatchingSubject() {
        String valid = tokenForSubject(SUBJECT_A);
        assertEquals(SUBJECT_A, AaniSupabase.tokenSubject(valid));
        assertEquals(valid, AaniSupabase.tokenForSubject(valid, SUBJECT_A));
    }

    @Test
    public void rejectsTwoPartJwtEvenWithValidSub() {
        String valid = tokenForSubject(SUBJECT_A);
        String twoParts = valid.substring(0, valid.lastIndexOf('.'));
        assertEquals("", AaniSupabase.tokenSubject(twoParts));
    }

    @Test
    public void rejectsFourPartJwt() {
        String valid = tokenForSubject(SUBJECT_A);
        assertEquals("", AaniSupabase.tokenSubject(valid + ".extra"));
    }

    @Test
    public void rejectsEmptySegments() {
        String payload = base64Url("{\"sub\":\"" + SUBJECT_A + "\"}");
        assertEquals("", AaniSupabase.tokenSubject("." + payload + ".sig"));
        assertEquals("", AaniSupabase.tokenSubject(base64Url("{\"alg\":\"none\"}") + "..sig"));
        assertEquals("", AaniSupabase.tokenSubject(base64Url("{\"alg\":\"none\"}") + "." + payload + "."));
    }

    @Test
    public void rejectsInvalidHeader() {
        String payload = base64Url("{\"sub\":\"" + SUBJECT_A + "\"}");
        assertEquals("", AaniSupabase.tokenSubject(base64Url("not-json") + "." + payload + ".sig"));
        assertEquals("", AaniSupabase.tokenSubject(base64Url("[]") + "." + payload + ".sig"));
        assertEquals("", AaniSupabase.tokenSubject("bad*chars." + payload + ".sig"));
    }

    @Test
    public void rejectsInvalidPayload() {
        String header = base64Url("{\"alg\":\"HS256\"}");
        assertEquals("", AaniSupabase.tokenSubject(header + "." + base64Url("not-json") + ".sig"));
        assertEquals("", AaniSupabase.tokenSubject(header + "." + base64Url("\"text\"") + ".sig"));
        assertEquals("", AaniSupabase.tokenSubject(header + "." + base64Url("{\"sub\":\"x\"") + ".sig"));
    }

    @Test
    public void rejectsMissingEmptyOrNonStringSub() {
        String header = base64Url("{\"alg\":\"HS256\"}");
        assertEquals("", AaniSupabase.tokenSubject(header + "." + base64Url("{}") + ".sig"));
        assertEquals("", AaniSupabase.tokenSubject(header + "." + base64Url("{\"sub\":\"   \"}") + ".sig"));
        assertEquals("", AaniSupabase.tokenSubject(header + "." + base64Url("{\"sub\":123}") + ".sig"));
        assertEquals("", AaniSupabase.tokenSubject(header + "." + base64Url("{\"sub\":null}") + ".sig"));
        assertEquals("", AaniSupabase.tokenSubject(header + "." + base64Url("{\"sub\":[\"" + SUBJECT_A + "\"]}") + ".sig"));
    }

    @Test
    public void rejectsDifferentOrMissingSubjectKey() {
        String token = tokenForSubject(SUBJECT_A);
        assertEquals("", AaniSupabase.tokenForSubject(token, SUBJECT_B));
        assertEquals("", AaniSupabase.tokenForSubject(token, ""));
        assertEquals("", AaniSupabase.tokenForSubject(token, null));
        assertEquals("", AaniSupabase.tokenForSubject("not-a-jwt", SUBJECT_A));
    }

    @Test
    public void accountSwitchDoesNotReturnPreviousAccountToken() {
        String tokenA = tokenForSubject(SUBJECT_A);
        String tokenB = tokenForSubject(SUBJECT_B);
        assertEquals("", AaniSupabase.tokenForSubject(tokenA, SUBJECT_B));
        assertEquals(tokenB, AaniSupabase.tokenForSubject(tokenB, SUBJECT_B));
    }
}
