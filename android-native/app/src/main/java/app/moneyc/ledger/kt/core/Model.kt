package app.moneyc.ledger.kt.core

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull

/** 내역 하나. 웹앱 useLedger.fromRow 와 같은 뜻 */
data class Tx(
    val id: String,
    val income: Boolean,
    val amount: Long,
    val category: String,
    val memo: String = "",
    val date: String,
    val memberId: String? = null,
    val tags: List<String> = emptyList(),
    val cardId: String? = null,
    val inst: Int = 1,
    val createdAt: Long = 0,
    /** HH:MM:SS, 시각이 없는 내역은 null */
    val time: String? = null,
)

data class Member(val id: String, val name: String, val color: Int)
data class Card(val id: String, val name: String)
data class Category(val name: String, val icon: String)
data class Categories(val expense: List<Category>, val income: List<Category>)

/** 반복 내역 규칙 중 화면 계산에 쓰는 칸 */
data class Rule(
    val id: String,
    val income: Boolean,
    val amount: Long,
    val category: String,
    val day: Int,
    val start: String,
    val end: String?,
    val last: String?,
    val active: Boolean,
    val srcTx: String?,
)

data class LedgerData(
    val tx: List<Tx> = emptyList(),
    val budget: Long = 0,
    val members: List<Member> = emptyList(),
    val cards: List<Card> = emptyList(),
    val rules: List<Rule> = emptyList(),
    val categories: Categories = DEFAULT_CATEGORIES,
    val catBudgets: Map<String, Long> = emptyMap(),
)

/** 웹앱 _shared/defaultCategories.js 와 같아야 함 (비교 테스트가 확인) */
val DEFAULT_CATEGORIES = Categories(
    expense = listOf(
        "식비" to "🍚", "카페·간식" to "☕", "교통" to "🚌", "주거·통신" to "🏠", "생활용품" to "🧴", "쇼핑" to "🛍️",
        "의료·건강" to "💊", "문화·여가" to "🎬", "교육" to "📚", "경조사" to "🎁", "기타" to "📦",
    ).map { (n, i) -> Category(n, i) },
    income = listOf("월급" to "💼", "부수입" to "💡", "용돈" to "💌", "금융수입" to "📈", "기타" to "📦").map { (n, i) -> Category(n, i) },
)

// ---------- 서버 JSON → 앱 값 ----------
// 웹앱처럼, 설정 칸 하나의 형식이 맞지 않으면 그 칸만 빈 값으로 봄 (outbox.js sanitizeSetting)

internal fun JsonObject.str(k: String): String? = (this[k] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
internal fun JsonObject.long(k: String): Long? = (this[k] as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull
// bigint 칸은 글자로 올 수도 있음
private fun JsonObject.looseLong(k: String): Long? = (this[k] as? JsonPrimitive)?.contentOrNull?.toBigDecimalOrNull()?.toLong()
private fun JsonObject.absent(k: String) = this[k] == null || this[k] is JsonNull
private fun String?.within(max: Int) = this != null && isNotEmpty() && length <= max

private const val MAX_AMOUNT = 9_999_999_999L
private val TIME_HEAD = Regex("""^\d{2}:\d{2}:\d{2}""")
private val YM = Regex("""^\d{4}-(0[1-9]|1[0-2])$""")

fun parseTx(e: JsonElement): Tx? {
    val o = e as? JsonObject ?: return null
    return Tx(
        id = o.str("id") ?: return null,
        income = o.str("type") == "income",
        amount = o.looseLong("amount") ?: return null,
        category = o.str("category") ?: return null,
        memo = o.str("memo").orEmpty(),
        date = o.str("date")?.takeIf { it.length >= 10 } ?: return null,
        memberId = o.str("member_id"),
        tags = (o["tags"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty(),
        cardId = o.str("card_id"),
        inst = o.looseLong("inst_months")?.toInt()?.takeIf { it != 0 } ?: 1,
        createdAt = o.looseLong("created_at") ?: 0,
        time = o.str("tx_time")?.takeIf { TIME_HEAD.containsMatchIn(it) }?.take(8),
    )
}

/** 목록 설정: 하나라도 형식이 틀리거나 ID 가 겹치면 빈 목록 */
private fun <T> strictList(e: JsonElement?, max: Int, id: (T) -> String, read: (JsonObject) -> T?): List<T> {
    val arr = e as? JsonArray ?: return emptyList()
    if (arr.size > max) return emptyList()
    val out = arr.map { x -> (x as? JsonObject)?.let(read) ?: return emptyList() }
    return if (out.map(id).toSet().size == out.size) out else emptyList()
}

fun parseMembers(e: JsonElement?): List<Member> = strictList(e, 10, Member::id) { o ->
    val id = o.str("id"); val name = o.str("name"); val color = o.long("color")
    if (id.within(64) && name.within(12) && name!!.isNotBlank() && color != null && color in 0..99) Member(id!!, name, color.toInt()) else null
}

fun parseCards(e: JsonElement?): List<Card> = strictList(e, 10, Card::id) { o ->
    val id = o.str("id"); val name = o.str("name")
    val ok = id.within(40) && name.within(16) && name!!.isNotBlank() &&
        o.long("payDay") in 1L..31L && o.long("closeDay") in 1L..31L && o.long("color") in 0L..99L
    if (ok) Card(id!!, name!!) else null
}

fun parseRules(e: JsonElement?): List<Rule> = strictList(e, 100, Rule::id) { o ->
    val id = o.str("id"); val type = o.str("type"); val category = o.str("category")
    val amount = o.long("amount"); val day = o.long("day")
    val start = o.str("start"); val end = o.str("end"); val last = o.str("last")
    val active = (o["active"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull
    val ok = id.within(40) && (type == "expense" || type == "income") && amount in 1L..MAX_AMOUNT && category.within(20) &&
        day in 1L..31L && start != null && YM.matches(start) &&
        (o.absent("end") || (end != null && YM.matches(end))) && (o.absent("last") || (last != null && YM.matches(last))) && active != null
    if (ok) Rule(id!!, type == "income", amount!!, category!!, day!!.toInt(), start!!, end, last, active!!, o.str("srcTx")) else null
}

fun parseCategories(e: JsonElement?): Categories {
    val o = e as? JsonObject ?: return DEFAULT_CATEGORIES
    fun side(k: String) = strictList(o[k], 30, Category::name) { c ->
        val name = c.str("name"); val icon = c.str("icon")
        if (name.within(20) && name!!.isNotBlank() && icon.within(8)) Category(name, icon!!) else null
    }
    val exp = side("expense"); val inc = side("income")
    return if (exp.isEmpty() || inc.isEmpty()) DEFAULT_CATEGORIES else Categories(exp, inc)
}

fun parseCatBudgets(e: JsonElement?): Map<String, Long> {
    val o = e as? JsonObject ?: return emptyMap()
    if (o.size > 60) return emptyMap()
    return o.entries.associate { (k, _) ->
        val v = o.long(k)
        if (!k.within(20) || v !in 1L..MAX_AMOUNT) return emptyMap()
        k to v!!
    }
}

fun parseLedger(tx: JsonArray, settings: JsonObject?): LedgerData {
    val s = settings ?: JsonObject(emptyMap())
    return LedgerData(
        tx = tx.mapNotNull(::parseTx),
        budget = s.looseLong("budget")?.takeIf { it in 0L..MAX_AMOUNT } ?: 0,
        members = parseMembers(s["members"]),
        cards = parseCards(s["cards"]),
        rules = parseRules(s["recurring"]),
        categories = parseCategories(s["categories"]),
        catBudgets = parseCatBudgets(s["cat_budgets"]),
    )
}
