package app.moneyc.ledger.kt.core

import java.time.LocalDate
import java.time.YearMonth
import java.util.Locale
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/*
 * 화면에 보이는 숫자와 문구를 정하는 규칙. 웹앱과 결과가 같아야 함.
 * 웹 쪽 규칙이나 여기를 바꾸면: node tests/native/golden.mjs --write → gradlew testDebugUnitTest (비교 테스트)
 */

private const val SHARED_LABEL = "공동"
private val WEEKDAYS = listOf("일", "월", "화", "수", "목", "금", "토")

/** 자바스크립트 Math.round 와 같은 반올림 (0.5 는 항상 위로) */
internal fun jsRound(x: Double): Long = floor(x + 0.5).toLong()

fun won(n: Long): String = String.format(Locale.US, "%,d원", n)
fun won(n: Double): String = won(jsRound(n))
fun signedWon(n: Long): String = (if (n < 0) "-" else "") + won(abs(n))

data class Totals(val inc: Long, val exp: Long)

fun sumByType(list: List<Tx>) = Totals(
    inc = list.filter { it.income }.sumOf { it.amount },
    exp = list.filter { !it.income }.sumOf { it.amount },
)

fun inMonth(list: List<Tx>, ym: YearMonth): List<Tx> = list.filter { it.date.startsWith(ym.toString()) }

// ---------- 누가 ----------
sealed interface Who {
    data object All : Who
    data object Shared : Who
    data class Person(val id: String) : Who
}

fun findMember(members: List<Member>, id: String?): Member? = id?.let { m -> members.find { it.id == m } }

/** 등록된 사람이면 그 사람, 비었거나 지워진 사람이면 공동 */
fun filterByOwner(list: List<Tx>, members: List<Member>, who: Who): List<Tx> = when (who) {
    Who.All -> list
    Who.Shared -> list.filter { findMember(members, it.memberId) == null }
    is Who.Person -> list.filter { it.memberId == who.id && findMember(members, it.memberId) != null }
}

// ---------- 요약 ----------
data class SummaryText(val balance: String, val rate: String, val inc: String, val exp: String, val compare: String?)

fun summary(all: List<Tx>, members: List<Member>, who: Who, ym: YearMonth, today: LocalDate): SummaryText {
    val mine = filterByOwner(all, members, who)
    val t = sumByType(inMonth(mine, ym))
    val balance = t.inc - t.exp
    val rate = if (t.inc > 0) "저축률 ${max(-999, jsRound(balance.toDouble() / t.inc * 100))}%" else "수입을 기록하면 저축률이 보여요"

    // 진행 중인 달이면 지난달도 같은 날짜까지만. 단 이번 달 말일이면 지난달 끝까지
    val current = YearMonth.from(today) == ym
    val prev = ym.minusMonths(1)
    val cutCur = if (current) today.dayOfMonth else ym.lengthOfMonth()
    val cutPrev = if (current && today.dayOfMonth != ym.lengthOfMonth()) min(today.dayOfMonth, prev.lengthOfMonth()) else prev.lengthOfMonth()
    fun spent(m: YearMonth, cut: Int) = inMonth(mine, m).filter { !it.income && it.date.substring(8, 10).toInt() <= cut }.sumOf { it.amount }
    val prevTotal = spent(prev, cutPrev)
    val diff = spent(ym, cutCur) - prevTotal
    val compare = if (prevTotal > 0 && diff != 0L) {
        "${if (current) "지난달 같은 기간보다" else "지난달보다"} ${won(abs(diff))} ${if (diff > 0) "더 씀" else "덜 씀"}"
    } else null
    return SummaryText(signedWon(balance), rate, won(t.inc), won(t.exp), compare)
}

// ---------- 예산 ----------
private fun ymNum(ym: String): Int = ym.substring(0, 4).toInt() * 12 + ym.substring(5, 7).toInt() - 1

/** 이번 달 남은 날에 자동으로 기록될 반복 지출 */
fun upcomingThisMonth(rules: List<Rule>, today: LocalDate): List<Rule> {
    val ym = YearMonth.from(today)
    val cur = ymNum(ym.toString())
    return rules.filter { r ->
        r.active && !r.income && ymNum(r.start) <= cur && (r.end == null || ymNum(r.end) >= cur) &&
            (r.last == null || ymNum(r.last) < cur) && min(r.day, ym.lengthOfMonth()) > today.dayOfMonth
    }
}

data class BudgetText(val spent: String, val budget: String, val percent: Long, val over: Boolean, val fraction: Float, val foot: String)

/** 예산은 "누가" 필터와 상관없이 모두의 지출 기준. 예산이 없으면 null */
fun budgetText(data: LedgerData, ym: YearMonth, today: LocalDate): BudgetText? {
    val budget = data.budget
    if (budget <= 0) return null
    val exp = sumByType(inMonth(data.tx, ym)).exp
    val left = budget - exp
    val over = exp > budget
    val now = YearMonth.from(today)
    val foot = when {
        over -> "예산을 ${won(-left)} 넘었어요."
        ym == now -> {
            val planned = upcomingThisMonth(data.rules, today).sumOf { it.amount }
            val remain = ym.lengthOfMonth() - today.dayOfMonth + 1
            val free = left - planned
            if (free < 0) "곧 기록될 반복 지출 ${won(planned)}까지 더하면 예산을 ${won(-free)} 넘어요."
            else "남은 ${remain}일 동안 하루 ${won(free.toDouble() / remain)}까지 쓸 수 있어요." +
                if (planned > 0) " (곧 기록될 반복 지출 ${won(planned)} 빼고)" else ""
        }
        ym > now -> "아직 ${won(left)} 남았어요."
        else -> "예산 안에서 ${won(left)} 남겼어요."
    }
    val ratio = exp.toDouble() / budget
    return BudgetText(won(exp), won(budget), jsRound(ratio * 100), over, min(1.0, ratio).toFloat(), foot)
}

data class CatBudgetText(val name: String, val spent: String, val budget: String, val percent: Long, val over: Boolean, val warn: Boolean, val fraction: Float, val foot: String)

fun catBudgetTexts(data: LedgerData, ym: YearMonth, today: LocalDate): List<CatBudgetText> {
    val spentBy = inMonth(data.tx, ym).filter { !it.income }.groupBy { it.category }.mapValues { (_, l) -> l.sumOf { it.amount } }
    val plannedBy = if (ym == YearMonth.from(today)) {
        upcomingThisMonth(data.rules, today).groupBy { it.category }.mapValues { (_, l) -> l.sumOf { it.amount } }
    } else emptyMap()
    return data.catBudgets.map { (name, budget) ->
        val spent = spentBy[name] ?: 0
        val planned = plannedBy[name] ?: 0
        val ratio = spent.toDouble() / budget
        val foot = when {
            ratio > 1 -> "${won(spent - budget)} 넘었어요"
            planned > 0 && spent + planned > budget -> "곧 기록될 반복 ${won(planned)}까지 더하면 ${won(spent + planned - budget)} 넘어요"
            else -> "${won(budget - spent - planned)} 남음" + if (planned > 0) " (반복 ${won(planned)} 빼고)" else ""
        }
        ratio to CatBudgetText(name, won(spent), won(budget), jsRound(ratio * 100), ratio > 1, ratio in 0.8..1.0, min(1.0, ratio).toFloat(), foot)
    }.sortedByDescending { it.first }.map { it.second }
}

// ---------- 카테고리별 지출 ----------
data class CategoryShare(val name: String, val amount: Long, val percent: Int)

/** 큰 금액 순. 퍼센트는 합이 정확히 100 이 되게 버린 소수점이 큰 순서로 1씩 더함 */
fun categoryShares(list: List<Tx>): List<CategoryShare> {
    val by = LinkedHashMap<String, Long>()
    for (t in list) if (!t.income) by[t.category] = (by[t.category] ?: 0) + t.amount
    val rows = by.entries.sortedByDescending { it.value }
    val total = rows.sumOf { it.value }
    if (total == 0L) return emptyList()
    val raw = rows.map { it.value.toDouble() / total * 100 }
    val pct = raw.map { floor(it).toInt() }.toMutableList()
    val left = 100 - pct.sum()
    raw.indices.sortedByDescending { raw[it] - pct[it] }.take(max(0, left)).forEach { pct[it] += 1 }
    return rows.mapIndexed { i, e -> CategoryShare(e.key, e.value, pct[i]) }
}

fun iconOf(cats: Categories, income: Boolean, name: String): String =
    (if (income) cats.income else cats.expense).find { it.name == name }?.icon ?: "📦"

// ---------- 내역 목록 ----------
enum class TypeFilter { ALL, EXPENSE, INCOME }

fun visibleTx(items: List<Tx>, data: LedgerData, filter: TypeFilter, query: String): List<Tx> {
    val q = query.trim().lowercase(Locale.ROOT)
    fun String.has(s: String) = lowercase(Locale.ROOT).contains(s)
    return items
        .filter { filter == TypeFilter.ALL || it.income == (filter == TypeFilter.INCOME) }
        .filter { t ->
            q.isEmpty() || t.memo.has(q) || t.category.has(q) ||
                (data.members.isNotEmpty() && (findMember(data.members, t.memberId)?.name ?: SHARED_LABEL).has(q)) ||
                (data.cards.find { it.id == t.cardId }?.name.orEmpty().has(q)) ||
                t.tags.any { it.has(q.removePrefix("#")) }
        }
        // 날짜 최신 → 같은 날은 늦은 시각 → 시각 없는 것 → 늦게 입력한 것
        .sortedWith(compareByDescending<Tx> { it.date }.thenByDescending { it.time.orEmpty() }.thenByDescending { it.createdAt })
}

fun dayLabel(date: String, today: LocalDate): String {
    val d = runCatching { LocalDate.parse(date) }.getOrNull() ?: return date
    return if (d == today) "오늘" else "${d.monthValue}월 ${d.dayOfMonth}일 ${WEEKDAYS[d.dayOfWeek.value % 7]}요일"
}

fun daySumText(rows: List<Tx>): String {
    val s = sumByType(rows)
    return listOfNotNull(if (s.inc > 0) "+${won(s.inc)}" else null, if (s.exp > 0) "-${won(s.exp)}" else null).joinToString(" ")
}

fun amountText(t: Tx) = (if (t.income) "+" else "-") + won(t.amount)
fun memberLabel(members: List<Member>, id: String?) = findMember(members, id)?.name ?: SHARED_LABEL

/** 반복과 연결된 내역인지 (자동 기록 rec-… 또는 반복으로 바꾼 원래 내역) */
fun isRepeat(rules: List<Rule>, id: String) = id.startsWith("rec-") || rules.any { it.srcTx == id }
fun isShopping(id: String) = id.startsWith("shop-")

// ---------- 메모 속 링크 ----------
private val URL_RE = Regex("""\bhttps?://[^\s<>"'`]+""", RegexOption.IGNORE_CASE)

/** http/https 주소만, 최대 5개. 문장 끝 문장부호와 짝 없는 닫는 괄호는 뗌 (웹앱 lib/links.js) */
fun extractLinks(text: String): List<String> = URL_RE.findAll(text).map { m ->
    var s = m.value
    while (s.isNotEmpty()) {
        val c = s.last()
        val drop = when (c) {
            ')' -> s.count { it == ')' } > s.count { it == '(' }
            ']' -> s.count { it == ']' } > s.count { it == '[' }
            else -> c in ".,;:!?。、」』'\""
        }
        if (!drop) break
        s = s.dropLast(1)
    }
    s
}.distinct().take(5).toList()
