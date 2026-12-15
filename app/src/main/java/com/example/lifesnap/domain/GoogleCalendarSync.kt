package com.example.lifesnap.domain

import android.Manifest
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.provider.CalendarContract
import androidx.core.content.ContextCompat
import com.example.lifesnap.data.model.SnapItem
import java.util.TimeZone

object GoogleCalendarSync {

    fun hasCalendarPermission(context: Context): Boolean {
        val read = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.READ_CALENDAR
        ) == PackageManager.PERMISSION_GRANTED
        val write = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.WRITE_CALENDAR
        ) == PackageManager.PERMISSION_GRANTED
        return read && write
    }

    fun syncItemsToDeviceCalendar(context: Context, items: List<SnapItem>): Int {
        if (!hasCalendarPermission(context)) return 0
        val calendarId = findPrimaryCalendarId(context) ?: return 0
        val timeZone = TimeZone.getDefault().id
        var synced = 0

        items.forEach { item ->
            val values = ContentValues().apply {
                put(CalendarContract.Events.DTSTART, item.dueDateEpochMillis)
                put(CalendarContract.Events.DTEND, item.dueDateEpochMillis + 3_600_000L)
                put(CalendarContract.Events.TITLE, "[LifeSnap] ${item.title}")
                put(
                    CalendarContract.Events.DESCRIPTION,
                    buildString {
                        append("Categoria: ${item.category.label}\n")
                        append("Responsável: ${item.assigneeName}\n")
                        if (item.amountText.isNotBlank()) append("Valor/Detalhe: ${item.amountText}\n")
                        if (item.notes.isNotBlank()) append("Notas: ${item.notes}")
                    }
                )
                put(CalendarContract.Events.CALENDAR_ID, calendarId)
                put(CalendarContract.Events.EVENT_TIMEZONE, timeZone)
            }
            val uri = runCatching {
                context.contentResolver.insert(CalendarContract.Events.CONTENT_URI, values)
            }.getOrNull()
            if (uri != null) synced++
        }
        return synced
    }

    fun openSingleEventInGoogleCalendar(context: Context, item: SnapItem) {
        val intent = Intent(Intent.ACTION_INSERT).apply {
            data = CalendarContract.Events.CONTENT_URI
            putExtra(CalendarContract.Events.TITLE, "[LifeSnap] ${item.title}")
            putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, item.dueDateEpochMillis)
            putExtra(CalendarContract.EXTRA_EVENT_END_TIME, item.dueDateEpochMillis + 3_600_000L)
            putExtra(
                CalendarContract.Events.DESCRIPTION,
                "Categoria: ${item.category.label} | ${item.amountText}\n${item.notes}"
            )
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }

    private fun findPrimaryCalendarId(context: Context): Long? {
        val projection = arrayOf(
            CalendarContract.Calendars._ID,
            CalendarContract.Calendars.IS_PRIMARY
        )
        return runCatching {
            context.contentResolver.query(
                CalendarContract.Calendars.CONTENT_URI,
                projection,
                "${CalendarContract.Calendars.VISIBLE} = 1",
                null,
                "${CalendarContract.Calendars.IS_PRIMARY} DESC"
            )?.use { cursor ->
                if (cursor.moveToFirst()) cursor.getLong(0) else null
            }
        }.getOrNull()
    }
}
