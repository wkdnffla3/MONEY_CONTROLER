package app.moneyc.ledger.kt

import app.moneyc.ledger.kt.core.*
import java.time.LocalDate
import java.time.YearMonth
import kotlinx.serialization.json.*
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** 웹앱 코드로 만든 비교 자료(golden.json)와 코틀린 규칙의 결과가 같은지. 만드는 법: tests/native/golden.mjs */
class GoldenTest {
    private val golden = Json.parseToJsonElement(javaClass.getResource("/golden.json")!!.readText()).jsonObject
    private val tx = golden["tx"]!!.jsonArray

    @Test fun `웹앱과 숫자와 문구가 같다`() {
        val cases = golden["cases"]!!.jsonArray
        assertTrue(cases.size >= 50)
        for (c in cases.map { it.jsonObject }) {
            val name = "${c["settings"]} 오늘 ${c["today"]} 보는 달 ${c["ym"]} 누가 ${c["who"]}"
            val data = parseLedger(tx, golden["settings"]!!.jsonObject[c.text("settings")]!!.jsonObject)
            val today = LocalDate.parse(c.text("today"))
            val ym = YearMonth.parse(c.text("ym"))
            val who = when (val w = c.text("who")) { "all" -> Who.All; "shared" -> Who.Shared; else -> Who.Person(w!!) }
            val want = c["expect"]!!.jsonObject

            val s = summary(data.tx, data.members, who, ym, today)
            val ws = want["summary"]!!.jsonObject
            assertEquals(name, listOf("balance", "rate", "inc", "exp", "compare").map { ws.text(it) }, listOf(s.balance, s.rate, s.inc, s.exp, s.compare))

            val b = budgetText(data, ym, today)
            val wb = want["budget"] as? JsonObject
            assertEquals("$name 예산", wb?.let { listOf(it.text("top"), it.text("foot"), it.text("over")) }, b?.let { listOf("${it.spent} / ${it.budget}${it.percent}%", it.foot, it.over.toString()) })

            assertEquals("$name 카테고리 예산", want.texts("catBudgets"), catBudgetTexts(data, ym, today).map {
                val level = if (it.over) "over" else if (it.warn) "warn" else ""
                "$level|${iconOf(data.categories, false, it.name)} ${it.name}|${it.spent} / ${it.budget}|${it.foot}${it.percent}%"
            })

            val view = filterByOwner(inMonth(data.tx, ym), data.members, who)
            assertEquals("$name 카테고리별 지출", want.texts("shares"), categoryShares(view).map { "${it.name} ${it.percent}%${won(it.amount)}" })

            for ((key, groups) in want["lists"]!!.jsonObject) {
                val filter = when (key.substringBefore(':')) { "all" -> TypeFilter.ALL; "expense" -> TypeFilter.EXPENSE; else -> TypeFilter.INCOME }
                val got = visibleTx(view, data, filter, key.substringAfter(':')).groupBy { it.date }.map { (d, rows) ->
                    dayLabel(d, today) + daySumText(rows) to rows.map { t ->
                        val marks = (if (isRepeat(data.rules, t.id)) "🔁" else "") + (if (isShopping(t.id)) "🛒" else "") + (t.time?.take(5) ?: "")
                        "${iconOf(data.categories, t.income, t.category)}|${t.category}$marks|${amountText(t)}"
                    }
                }
                val exp = groups.jsonArray.map { it.jsonObject }.map { it.text("head") to it.texts("rows") }
                assertEquals("$name 목록 $key", exp, got)
            }
        }
    }

    private fun JsonObject.text(k: String) = this[k]?.jsonPrimitive?.contentOrNull
    private fun JsonObject.texts(k: String) = this[k]!!.jsonArray.map { it.jsonPrimitive.content }
}
