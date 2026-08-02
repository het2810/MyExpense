package com.myexpense.backend.entity;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;

/** Persists {@link OtpChannel} as its lowercase column value, not the enum name. */
@Converter(autoApply = true)
public class OtpChannelConverter implements AttributeConverter<OtpChannel, String> {

    @Override
    public String convertToDatabaseColumn(OtpChannel attribute) {
        return attribute == null ? null : attribute.getValue();
    }

    @Override
    public OtpChannel convertToEntityAttribute(String dbData) {
        return dbData == null ? null : OtpChannel.fromValue(dbData);
    }
}
