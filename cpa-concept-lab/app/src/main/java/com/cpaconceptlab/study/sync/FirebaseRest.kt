package com.cpaconceptlab.study.sync

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.Instant

/**
 * Firebase Authentication · Cloud Firestore REST 클라이언트(Firebase SDK 없이 HTTPS 만 사용).
 * 클라이언트 공개 구성값(API 키·프로젝트 ID)만 쓴다. 비밀키·서비스 계정은 쓰지 않는다.
 * 데이터 보호는 Firebase 인증 토큰 + Firestore 보안 규칙(본인 문서만)으로 한다.
 */
class FirebaseRest(private val ep: Endpoints) {
    data class Endpoints(
        val apiKey: String,
        val projectId: String,
        val authBase: String = "https://identitytoolkit.googleapis.com",
        val tokenBase: String = "https://securetoken.googleapis.com",
        val firestoreBase: String = "https://firestore.googleapis.com",
    ) {
        companion object {
            /** 운영: cpa-concept-lab 프로젝트(웹 공개 구성값) */
            val PRODUCTION = Endpoints(apiKey = "AIzaSyCFV6XaRb6tmUi2IPWluhAfhtHrFyjkXkc", projectId = "cpa-concept-lab")
            /** 테스트 전용: 로컬 에뮬레이터 */
            fun emulator(projectId: String, host: String = "127.0.0.1") = Endpoints(
                apiKey = "fake-api-key", projectId = projectId,
                authBase = "http://$host:9099/identitytoolkit.googleapis.com", tokenBase = "http://$host:9099/securetoken.googleapis.com",
                firestoreBase = "http://$host:8080",
            )
        }
    }

    class HttpError(val code: Int, val body: String) : IOException("HTTP $code: ${body.take(300)}")

    data class Session(val uid: String, val idToken: String, val refreshToken: String, val expiresAt: Long, val email: String, val name: String)

    private val json = Json { ignoreUnknownKeys = true }

    /* ── 인증 ── */

    /** Google ID 토큰으로 Firebase 로그인 */
    suspend fun signInWithGoogle(googleIdToken: String, now: Long): Session {
        val body = buildJsonObject {
            put("postBody", "id_token=${enc(googleIdToken)}&providerId=google.com")
            put("requestUri", "http://localhost")
            put("returnIdpCredential", true)
            put("returnSecureToken", true)
        }
        val r = http("POST", "${ep.authBase}/v1/accounts:signInWithIdp?key=${ep.apiKey}", body.toString(), null).jsonObject
        return Session(
            uid = r.s("localId"), idToken = r.s("idToken"), refreshToken = r.s("refreshToken"),
            expiresAt = now + (r.s("expiresIn").toLongOrNull() ?: 3600) * 1000, email = r.s("email"), name = r.s("displayName"),
        )
    }

    /** ID 토큰 갱신(1시간마다) */
    suspend fun refresh(s: Session, now: Long): Session {
        val form = "grant_type=refresh_token&refresh_token=${enc(s.refreshToken)}"
        val r = http("POST", "${ep.tokenBase}/v1/token?key=${ep.apiKey}", form, null, "application/x-www-form-urlencoded").jsonObject
        return s.copy(idToken = r.s("id_token"), refreshToken = r.s("refresh_token").ifEmpty { s.refreshToken }, expiresAt = now + (r.s("expires_in").toLongOrNull() ?: 3600) * 1000)
    }

    /* ── Firestore ── */

    private val root get() = "projects/${ep.projectId}/databases/(default)/documents"
    fun docName(path: String) = "$root/$path"

    data class Doc(val id: String, val fields: Map<String, Any?>, val updateTimeMs: Long)

    suspend fun getDoc(path: String, token: String): Doc? = try {
        val o = http("GET", "${ep.firestoreBase}/v1/${docName(path)}", null, token).jsonObject
        Doc(path.substringAfterLast('/'), fieldsOf(o), 0)
    } catch (e: HttpError) {
        if (e.code == 404) null else throw e
    }

    /** 컬렉션 문서 조회(필드 u 가 since 보다 큰 것만; since 가 null 이면 전부) */
    suspend fun query(parentPath: String, collection: String, sinceMs: Long?, token: String): List<Doc> {
        val q = buildJsonObject {
            put("structuredQuery", buildJsonObject {
                put("from", buildJsonArray { add(buildJsonObject { put("collectionId", collection) }) })
                if (sinceMs != null) put("where", buildJsonObject {
                    put("fieldFilter", buildJsonObject {
                        put("field", buildJsonObject { put("fieldPath", "u") })
                        put("op", "GREATER_THAN")
                        put("value", buildJsonObject { put("timestampValue", Instant.ofEpochMilli(sinceMs).toString()) })
                    })
                })
            })
        }
        val arr = http("POST", "${ep.firestoreBase}/v1/${docName(parentPath)}:runQuery", q.toString(), token).jsonArray
        return arr.mapNotNull { (it as? JsonObject)?.get("document")?.jsonObject }.map { d ->
            Doc(d.s("name").substringAfterLast('/'), fieldsOf(d), 0)
        }
    }

    /** 여러 쓰기를 한 번에(원자적) */
    suspend fun commit(writes: List<JsonObject>, token: String) {
        if (writes.isEmpty()) return
        http("POST", "${ep.firestoreBase}/v1/$root:commit", buildJsonObject { put("writes", JsonArray(writes)) }.toString(), token)
    }

    /** 맵 필드 r 의 지정 키만 병합 쓰기 + u = 서버 시각 */
    fun mergeRecordsWrite(path: String, records: Map<String, Map<String, Any?>>): JsonObject = buildJsonObject {
        put("update", buildJsonObject {
            put("name", docName(path))
            put("fields", buildJsonObject {
                put("r", buildJsonObject { put("mapValue", buildJsonObject { put("fields", JsonObject(records.mapValues { value(it.value) })) }) })
            })
        })
        put("updateMask", buildJsonObject { put("fieldPaths", JsonArray(records.keys.map { JsonPrimitive("r." + quote(it)) })) })
        put("updateTransforms", serverTime("u"))
    }

    /** 문서 전체 쓰기(+ 서버 시각 필드) */
    fun setWrite(path: String, fields: Map<String, Any?>, serverTimeField: String?): JsonObject = buildJsonObject {
        put("update", buildJsonObject {
            put("name", docName(path))
            put("fields", JsonObject(fields.mapValues { value(it.value) }))
        })
        if (serverTimeField != null) put("updateTransforms", serverTime(serverTimeField))
    }

    fun deleteWrite(path: String): JsonObject = buildJsonObject { put("delete", docName(path)) }

    private fun serverTime(field: String) = buildJsonArray {
        add(buildJsonObject { put("fieldPath", field); put("setToServerValue", "REQUEST_TIME") })
    }

    /* ── 값 변환 ── */

    companion object {
        /** 필드 경로 구간 따옴표(키에 | - 같은 문자가 있으므로 항상 백틱으로 감싼다) */
        fun quote(seg: String) = "`" + seg.replace("\\", "\\\\").replace("`", "\\`") + "`"

        fun value(v: Any?): JsonObject = buildJsonObject {
            when (v) {
                null -> put("nullValue", JsonNull)
                is Boolean -> put("booleanValue", v)
                is Int, is Long -> put("integerValue", v.toString())
                is Double -> put("doubleValue", v)
                is Float -> put("doubleValue", v.toDouble())
                is String -> put("stringValue", v)
                is Map<*, *> -> put("mapValue", buildJsonObject { put("fields", JsonObject(v.entries.associate { (k, x) -> k.toString() to value(x) })) })
                else -> throw IllegalArgumentException("지원하지 않는 값: ${v::class}")
            }
        }

        fun parse(o: JsonObject): Any? {
            val (type, raw) = o.entries.firstOrNull() ?: return null
            return when (type) {
                "nullValue" -> null
                "booleanValue" -> raw.jsonPrimitive.booleanOrNull
                "integerValue" -> raw.jsonPrimitive.contentOrNull?.toLongOrNull()
                "doubleValue" -> raw.jsonPrimitive.contentOrNull?.toDoubleOrNull()
                "stringValue" -> raw.jsonPrimitive.contentOrNull
                "timestampValue" -> raw.jsonPrimitive.contentOrNull?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() }
                "mapValue" -> (raw.jsonObject["fields"] as? JsonObject)?.mapValues { parse(it.value.jsonObject) } ?: emptyMap<String, Any?>()
                else -> null
            }
        }

        private fun fieldsOf(doc: JsonObject): Map<String, Any?> =
            (doc["fields"] as? JsonObject)?.mapValues { parse(it.value.jsonObject) } ?: emptyMap()

        private fun JsonObject.s(k: String) = (this[k] as? JsonPrimitive)?.contentOrNull ?: ""
        private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")
    }

    private suspend fun http(method: String, url: String, body: String?, token: String?, contentType: String = "application/json"): JsonElement =
        withContext(Dispatchers.IO) {
            val c = URL(url).openConnection() as HttpURLConnection
            try {
                c.requestMethod = method
                c.connectTimeout = 15_000
                c.readTimeout = 30_000
                c.setRequestProperty("Accept", "application/json")
                if (token != null) c.setRequestProperty("Authorization", "Bearer $token")
                if (body != null) {
                    c.doOutput = true
                    c.setRequestProperty("Content-Type", "$contentType; charset=utf-8")
                    c.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                }
                val code = c.responseCode
                val text = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
                if (code !in 200..299) throw HttpError(code, text)
                if (text.isBlank()) JsonObject(emptyMap()) else json.parseToJsonElement(text)
            } finally {
                c.disconnect()
            }
        }
}
