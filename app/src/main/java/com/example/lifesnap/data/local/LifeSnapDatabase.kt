package com.example.lifesnap.data.local

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.TypeConverters
import com.example.lifesnap.data.model.EntryMethod
import com.example.lifesnap.data.model.FamilyMember
import com.example.lifesnap.data.model.ItemCategory
import com.example.lifesnap.data.model.SnapItem
import java.util.concurrent.TimeUnit

@Database(
    entities = [SnapItem::class, FamilyMember::class],
    version = 1,
    exportSchema = false
)
@TypeConverters(Converters::class)
abstract class LifeSnapDatabase : RoomDatabase() {
    abstract fun snapDao(): SnapDao

    companion object {
        @Volatile
        private var instance: LifeSnapDatabase? = null

        fun getInstance(context: Context): LifeSnapDatabase {
            return instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    LifeSnapDatabase::class.java,
                    "lifesnap.db"
                ).build().also { instance = it }
            }
        }

        suspend fun seedDefaultsIfEmpty(dao: SnapDao) {
            if (dao.countFamilyMembers() == 0) {
                dao.insertFamilyMember(FamilyMember(name = "Você", role = "Responsável", colorHex = 0xFF2E7D5B))
                dao.insertFamilyMember(FamilyMember(name = "Família", role = "Compartilhado", colorHex = 0xFF5A7D9A))
            }
            if (dao.countItems() == 0) {
                val now = System.currentTimeMillis()
                dao.insertItem(
                    SnapItem(
                        title = "Conta de Energia Elétrica",
                        category = ItemCategory.BILL,
                        dueDateEpochMillis = now + TimeUnit.DAYS.toMillis(2),
                        amountText = "R$ 214,90",
                        notes = "Exemplo pré-confirmado. Você pode concluir ou remover a qualquer momento.",
                        assigneeName = "Você",
                        entryMethod = EntryMethod.PHOTO
                    )
                )
                dao.insertItem(
                    SnapItem(
                        title = "Reunião Escolar — Entrega de Boletim",
                        category = ItemCategory.SCHOOL,
                        dueDateEpochMillis = now + TimeUnit.DAYS.toMillis(4),
                        amountText = "",
                        notes = "Auditório principal às 18h30.",
                        assigneeName = "Família",
                        entryMethod = EntryMethod.MANUAL
                    )
                )
            }
        }
    }
}
