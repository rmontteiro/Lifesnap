package com.example.lifesnap.data.local

import androidx.room.Dao
import androidx.room.Delete
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import com.example.lifesnap.data.model.FamilyMember
import com.example.lifesnap.data.model.SnapItem
import kotlinx.coroutines.flow.Flow

@Dao
interface SnapDao {
    @Query("SELECT * FROM snap_items ORDER BY isCompleted ASC, dueDateEpochMillis ASC")
    fun observeAllItems(): Flow<List<SnapItem>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertItem(item: SnapItem): Long

    @Update
    suspend fun updateItem(item: SnapItem)

    @Delete
    suspend fun deleteItem(item: SnapItem)

    @Query("DELETE FROM snap_items")
    suspend fun deleteAllItems()

    @Query("SELECT COUNT(*) FROM snap_items")
    suspend fun countItems(): Int

    @Query("SELECT * FROM family_members ORDER BY id ASC")
    fun observeFamilyMembers(): Flow<List<FamilyMember>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertFamilyMember(member: FamilyMember): Long

    @Delete
    suspend fun deleteFamilyMember(member: FamilyMember)

    @Query("SELECT COUNT(*) FROM family_members")
    suspend fun countFamilyMembers(): Int

    @Query("DELETE FROM family_members")
    suspend fun deleteAllFamilyMembers()
}
