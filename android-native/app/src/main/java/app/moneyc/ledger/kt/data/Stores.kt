package app.moneyc.ledger.kt.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.put

interface SessionStore {
    fun read(): Session?
    fun write(s: Session?)
}

interface SnapshotStore {
    fun read(userId: String): Snapshot?
    fun write(userId: String, s: Snapshot)
    fun clear()
}

/** 로그인 정보. 휴대폰 보안 저장소(Keystore)의 키로 암호화해서 보관. 비밀번호는 저장하지 않음 */
class KeystoreSessionStore(context: Context) : SessionStore {
    private val prefs = context.getSharedPreferences("session", Context.MODE_PRIVATE)

    override fun read(): Session? = try {
        prefs.getString("s", null)?.let { saved ->
            val bytes = Base64.decode(saved, Base64.NO_WRAP)
            val cipher = Cipher.getInstance(MODE).apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, IV)) }
            val o = Json.parseToJsonElement(cipher.doFinal(bytes, IV, bytes.size - IV).toString(Charsets.UTF_8)).jsonObject
            fun t(k: String) = o.getValue(k).jsonPrimitive.content
            Session(t("userId"), t("email"), t("access"), t("refresh"), o.getValue("expiresAt").jsonPrimitive.long)
        }
    } catch (_: Exception) {
        null // 키가 바뀌었거나 손상됨 → 다시 로그인
    }

    override fun write(s: Session?) {
        if (s == null) { prefs.edit().clear().commit(); return }
        val json = buildJsonObject {
            put("userId", s.userId); put("email", s.email); put("access", s.accessToken); put("refresh", s.refreshToken); put("expiresAt", s.expiresAt)
        }.toString()
        val cipher = Cipher.getInstance(MODE).apply { init(Cipher.ENCRYPT_MODE, key()) }
        val out = cipher.iv + cipher.doFinal(json.toByteArray())
        prefs.edit().putString("s", Base64.encodeToString(out, Base64.NO_WRAP)).commit()
    }

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
            generateKey()
        }
    }

    private companion object { const val MODE = "AES/GCM/NoPadding"; const val ALIAS = "ledger-session"; const val IV = 12 }
}

/** 마지막으로 받은 가계부 사본 (인터넷이 없을 때 보여 줌). 앱 전용 폴더에 두고 로그아웃하면 지움 */
class FileSnapshotStore(private val dir: File) : SnapshotStore {
    private val file = File(dir, "ledger.json")

    override fun read(userId: String): Snapshot? = try {
        val o = Json.parseToJsonElement(file.readText()).jsonObject
        if (o["userId"]?.jsonPrimitive?.content != userId) null
        else Snapshot(o.getValue("ledgerId").jsonPrimitive.content, o["tx"] as JsonArray, o["settings"] as? JsonObject, o.getValue("fetchedAt").jsonPrimitive.long)
    } catch (_: Exception) {
        null
    }

    override fun write(userId: String, s: Snapshot) {
        val json = buildJsonObject {
            put("userId", userId); put("ledgerId", s.ledgerId); put("fetchedAt", s.fetchedAt)
            put("tx", s.tx); put("settings", s.settings ?: JsonNull)
        }.toString()
        // 쓰는 도중 꺼져도 예전 사본이 남게: 다른 파일에 다 쓴 뒤 바꿔치기
        val tmp = File(dir, "ledger.json.tmp")
        tmp.writeText(json)
        if (!tmp.renameTo(file)) tmp.delete()
    }

    override fun clear() { file.delete(); File(dir, "ledger.json.tmp").delete() }
}
