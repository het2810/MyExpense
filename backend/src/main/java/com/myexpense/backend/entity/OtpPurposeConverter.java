package com.myexpense.backend.entity;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;

/** Persists {@link OtpPurpose} as its lowercase column value, not the enum name. */
@Converter(autoApply = true)
public class OtpPurposeConverter implements AttributeConverter<OtpPurpose, String> {

    @Override
    public String convertToDatabaseColumn(OtpPurpose attribute) {
        return attribute == null ? null : attribute.getValue();
    }

    @Override
    public OtpPurpose convertToEntityAttribute(String dbData) {
        return dbData == null ? null : OtpPurpose.fromValue(dbData);
    }
}
