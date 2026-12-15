package com.example.lifesnap.data.local

import androidx.room.TypeConverter
import com.example.lifesnap.data.model.EntryMethod
import com.example.lifesnap.data.model.ItemCategory
import com.example.lifesnap.data.model.UncertaintyLevel

class Converters {
    @TypeConverter
    fun fromEntryMethod(value: EntryMethod): String = value.name

    @TypeConverter
    fun toEntryMethod(value: String): EntryMethod =
        runCatching { EntryMethod.valueOf(value) }.getOrDefault(EntryMethod.MANUAL)

    @TypeConverter
    fun fromItemCategory(value: ItemCategory): String = value.name

    @TypeConverter
    fun toItemCategory(value: String): ItemCategory =
        runCatching { ItemCategory.valueOf(value) }.getOrDefault(ItemCategory.OTHER)

    @TypeConverter
    fun fromUncertaintyLevel(value: UncertaintyLevel): String = value.name

    @TypeConverter
    fun toUncertaintyLevel(value: String): UncertaintyLevel =
        runCatching { UncertaintyLevel.valueOf(value) }.getOrDefault(UncertaintyLevel.LOW)
}
