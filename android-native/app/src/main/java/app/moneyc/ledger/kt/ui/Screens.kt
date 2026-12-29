package app.moneyc.ledger.kt.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.moneyc.ledger.kt.core.*
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private enum class Tab(val label: String) { HOME("홈"), LIST("내역"), MORE("더보기") }

/** onWeb: 아직 이 앱에 없는 기능을 웹앱으로 열기 (주소 뒷부분) */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MainScreen(state: UiState.Ready, today: LocalDate, onRefresh: () -> Unit, onSignOut: () -> Unit, onWeb: (String) -> Unit) {
    var tab by rememberSaveable { mutableStateOf(Tab.HOME) }
    var ymText by rememberSaveable { mutableStateOf(YearMonth.from(today).toString()) }
    var whoKey by rememberSaveable { mutableStateOf("all") }
    var filter by rememberSaveable { mutableStateOf(TypeFilter.ALL) }
    var query by rememberSaveable { mutableStateOf("") }
    var openId by rememberSaveable { mutableStateOf<String?>(null) }

    val data = state.data
    val ym = YearMonth.parse(ymText)
    // 보던 사람이 지워졌으면 전체로
    val who = when {
        whoKey == "shared" -> Who.Shared
        findMember(data?.members.orEmpty(), whoKey) != null -> Who.Person(whoKey)
        else -> Who.All
    }
    val opened = openId?.let { id -> data?.tx?.find { it.id == id } }
    if (opened != null) {
        BackHandler { openId = null }
        DetailScreen(opened, data!!, today, onBack = { openId = null }, onWeb = onWeb)
        return
    }
    BackHandler(tab != Tab.HOME) { tab = Tab.HOME }
    val listState = rememberLazyListState()
    val atTop by remember { derivedStateOf { listState.firstVisibleItemIndex == 0 } } // 내리면 버튼이 작아져 금액을 덜 가림

    Scaffold(
        bottomBar = {
            NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceContainer) {
                Tab.entries.forEach { t ->
                    val icon = when (t) { Tab.HOME -> Icons.Default.Home; Tab.LIST -> Icons.AutoMirrored.Filled.List; Tab.MORE -> Icons.Default.Menu }
                    NavigationBarItem(tab == t, { tab = t }, { Icon(icon, null) }, label = { Text(t.label) })
                }
            }
        },
        floatingActionButton = {
            if (tab != Tab.MORE) ExtendedFloatingActionButton(
                onClick = { onWeb("?action=add") }, icon = { Icon(Icons.Default.Add, "웹앱에서 내역 입력") }, expanded = atTop, text = { Text("웹앱에서 입력") },
                containerColor = MaterialTheme.colorScheme.primary, contentColor = MaterialTheme.colorScheme.onPrimary,
            )
        },
    ) { pad ->
        if (tab == Tab.MORE) { MoreScreen(state, Modifier.padding(pad), onSignOut, onWeb); return@Scaffold }
        LaunchedEffect(tab, ymText) { listState.scrollToItem(0) }
        PullToRefreshBox(state.refreshing && data != null, onRefresh, Modifier.padding(pad).fillMaxSize()) {
            LazyColumn(
                Modifier.fillMaxSize(), listState,
                contentPadding = PaddingValues(16.dp, 12.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                state.error?.let { item("error") { Notice(it, state.fetchedAt, onRefresh) } }
                if (data == null) {
                    if (state.error == null) item("loading") { Box(Modifier.fillMaxWidth().padding(64.dp), Alignment.Center) { CircularProgressIndicator() } }
                    return@LazyColumn
                }
                item("month") { MonthBar(ym, today) { ymText = it.toString() } }
                if (data.members.isNotEmpty()) item("who") { WhoFilter(data.members, who) { whoKey = it } }
                if (tab == Tab.HOME) home(data, ym, who, today) else txList(data, ym, who, today, filter, { filter = it }, query, { query = it }) { openId = it }
            }
        }
    }
}

@Composable
private fun Notice(error: String, fetchedAt: Long, onRetry: () -> Unit) = Panel {
    Text(error)
    if (fetchedAt > 0) {
        val at = Instant.ofEpochMilli(fetchedAt).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("M월 d일 HH:mm"))
        Text("${at}에 받은 내용을 보여 드려요.", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
    }
    TextButton(onRetry, contentPadding = PaddingValues(0.dp)) { Text("다시 시도") }
}

@Composable
private fun Panel(title: String? = null, content: @Composable ColumnScope.() -> Unit) {
    Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surfaceContainer) {
        Column(Modifier.fillMaxWidth().padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (title != null) Text(title, Modifier.semantics { heading() }, fontWeight = FontWeight.Bold, fontSize = 15.sp)
            content()
        }
    }
}

@Composable
private fun MonthBar(ym: YearMonth, today: LocalDate, onChange: (YearMonth) -> Unit) {
    val now = YearMonth.from(today)
    Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) {
        IconButton({ onChange(ym.minusMonths(1)) }) { Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, "이전 달") }
        Column(Modifier.clip(RoundedCornerShape(12.dp)).clickable(ym != now, onClickLabel = "이번 달로") { onChange(now) }.padding(16.dp, 4.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text("${ym.year}년 ${ym.monthValue}월", fontWeight = FontWeight.Bold, fontSize = 20.sp)
            Text(if (ym == now) "이번 달" else "누르면 이번 달로", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
        }
        IconButton({ onChange(ym.plusMonths(1)) }) { Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, "다음 달") }
    }
}

@Composable
private fun WhoFilter(members: List<Member>, who: Who, onChange: (String) -> Unit) {
    val c = LocalLedgerColors.current
    Row(Modifier.horizontalScroll(rememberScrollState()), Arrangement.spacedBy(8.dp)) {
        FilterChip(who == Who.All, { onChange("all") }, { Text("전체") })
        members.forEach { m -> FilterChip(who == Who.Person(m.id), { onChange(m.id) }, { Text(m.name) }, leadingIcon = { Dot(c.member(m)) }) }
        FilterChip(who == Who.Shared, { onChange("shared") }, { Text("공동") }, leadingIcon = { Dot(c.member(null)) })
    }
}

@Composable
private fun Dot(color: Color) = Box(Modifier.size(9.dp).background(color, CircleShape))

// ---------- 홈 ----------
private fun LazyListScope.home(data: LedgerData, ym: YearMonth, who: Who, today: LocalDate) {
    item("summary") {
        val s = remember(data, ym, who, today) { summary(data.tx, data.members, who, ym, today) }
        SummaryCard(s, ym, today)
    }
    item("budget") {
        val b = remember(data, ym, today) { budgetText(data, ym, today) }
        if (b != null) Panel("월 예산") {
            Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.Bottom) {
                Text("${b.spent} / ${b.budget}", Modifier.weight(1f), fontWeight = FontWeight.Bold)
                Text("${b.percent}%")
            }
            Bar(b.fraction, if (b.over) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary)
            Text(b.foot, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
            if (who != Who.All) Text("예산은 모두의 지출 합계 기준이에요.", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
        }
    }
    item("categories") {
        val rows = remember(data, ym, who) { categoryShares(filterByOwner(inMonth(data.tx, ym), data.members, who)) }
        Panel("카테고리별 지출") { CategoryDonut(data, rows) }
    }
    if (data.catBudgets.isNotEmpty()) item("catBudgets") {
        val rows = remember(data, ym, today) { catBudgetTexts(data, ym, today) }
        Panel("카테고리별 예산") {
            rows.forEach { r ->
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
                        Text("${iconOf(data.categories, false, r.name)} ${r.name}", Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text("${r.spent} / ${r.budget}", fontSize = 13.sp)
                    }
                    Bar(r.fraction, if (r.over) MaterialTheme.colorScheme.error else if (r.warn) Color(0xFFB8860B) else MaterialTheme.colorScheme.primary)
                    Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
                        Text(r.foot, Modifier.weight(1f), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
                        Text("${r.percent}%", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
                    }
                }
            }
        }
    }
}

@Composable
private fun SummaryCard(s: SummaryText, ym: YearMonth, today: LocalDate) {
    val label = if (ym == YearMonth.from(today)) "이번 달" else "${ym.monthValue}월"
    Surface(shape = RoundedCornerShape(24.dp), color = MaterialTheme.colorScheme.primary) {
        Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            val soft = MaterialTheme.colorScheme.onPrimary.copy(alpha = .8f)
            Text("$label 잔액", color = soft, fontSize = 13.sp)
            Text(s.balance, fontWeight = FontWeight.Bold, fontSize = if (s.balance.length >= 13) 26.sp else 32.sp)
            Text(s.rate, color = soft, fontSize = 13.sp)
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Column(Modifier.weight(1f)) { Text("수입", color = soft, fontSize = 13.sp); Text(s.inc, fontWeight = FontWeight.SemiBold, fontSize = 17.sp) }
                Column(Modifier.weight(1f)) { Text("지출", color = soft, fontSize = 13.sp); Text(s.exp, fontWeight = FontWeight.SemiBold, fontSize = 17.sp) }
            }
            s.compare?.let { Text(it, color = soft, fontSize = 13.sp) }
        }
    }
}

@Composable
private fun Bar(fraction: Float, color: Color) = Box(Modifier.fillMaxWidth().height(9.dp).clip(CircleShape).background(MaterialTheme.colorScheme.surfaceContainerHighest)) {
    Box(Modifier.fillMaxWidth(fraction).fillMaxHeight().clip(CircleShape).background(color))
}

@Composable
private fun CategoryDonut(data: LedgerData, rows: List<CategoryShare>) {
    if (rows.isEmpty()) { Text("이 달 지출이 아직 없어요.", color = MaterialTheme.colorScheme.onSurfaceVariant); return }
    val c = LocalLedgerColors.current
    val total = rows.sumOf { it.amount }.toFloat()
    Box(Modifier.fillMaxWidth(), Alignment.Center) {
        Canvas(Modifier.size(150.dp)) {
            val w = 22.dp.toPx()
            var start = -90f
            val gap = if (rows.size > 1) 2f else 0f
            rows.forEach { r ->
                val sweep = r.amount / total * 360f
                drawArc(c.category(data.categories, r.name), start, (sweep - gap).coerceAtLeast(.5f), false, Offset(w / 2, w / 2), Size(size.width - w, size.height - w), style = Stroke(w))
                start += sweep
            }
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text("최다", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
            Text(rows[0].name, Modifier.widthIn(max = 96.dp), fontWeight = FontWeight.Bold, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
    rows.forEach { r ->
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
            Dot(c.category(data.categories, r.name))
            Text("${iconOf(data.categories, false, r.name)} ${r.name}", Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text("${r.percent}%", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
            Text(won(r.amount))
        }
    }
}

// ---------- 내역 ----------
@OptIn(ExperimentalMaterial3Api::class)
private fun LazyListScope.txList(
    data: LedgerData, ym: YearMonth, who: Who, today: LocalDate,
    filter: TypeFilter, onFilter: (TypeFilter) -> Unit, query: String, onQuery: (String) -> Unit, onOpen: (String) -> Unit,
) {
    val month = filterByOwner(inMonth(data.tx, ym), data.members, who)
    val rows = visibleTx(month, data, filter, query)
    item("tools") {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                query, onQuery, Modifier.fillMaxWidth(), singleLine = true, shape = RoundedCornerShape(16.dp),
                placeholder = { Text("이 달에서 메모·카테고리·태그 검색", maxLines = 1, overflow = TextOverflow.Ellipsis) }, leadingIcon = { Icon(Icons.Default.Search, null) },
                trailingIcon = { if (query.isNotEmpty()) IconButton({ onQuery("") }) { Icon(Icons.Default.Clear, "검색어 지우기") } },
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                listOf(TypeFilter.ALL to "전체", TypeFilter.EXPENSE to "지출", TypeFilter.INCOME to "수입").forEach { (f, label) -> FilterChip(filter == f, { onFilter(f) }, { Text(label) }) }
                Spacer(Modifier.weight(1f))
                Text("${rows.size}건", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
            }
        }
    }
    if (rows.isEmpty()) item("empty") {
        Text(if (month.isEmpty()) "이 달의 내역이 아직 없어요." else "조건에 맞는 내역이 없어요.", Modifier.padding(24.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    items(rows.groupBy { it.date }.toList(), key = { it.first }) { (date, day) ->
        Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surfaceContainer) {
            Column(Modifier.padding(vertical = 8.dp)) {
                Row(Modifier.fillMaxWidth().padding(18.dp, 6.dp), Arrangement.SpaceBetween) {
                    Text(dayLabel(date, today), fontWeight = FontWeight.Bold, fontSize = 13.sp)
                    Text(daySumText(day), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
                }
                day.forEach { TxRow(it, data) { onOpen(it.id) } }
            }
        }
    }
}

@Composable
private fun TxRow(t: Tx, data: LedgerData, onClick: () -> Unit) {
    val c = LocalLedgerColors.current
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(18.dp, 9.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        Box(Modifier.size(42.dp).background(if (t.income) c.incomeSoft else MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(14.dp)), Alignment.Center) {
            Text(iconOf(data.categories, t.income, t.category), fontSize = 20.sp)
        }
        Column(Modifier.weight(1f)) {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(t.category, Modifier.weight(1f, fill = false), fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (isRepeat(data.rules, t.id)) Text("🔁", fontSize = 12.sp)
                if (isShopping(t.id)) Text("🛒", fontSize = 12.sp)
                t.time?.let { Text(it.take(5), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp) }
            }
            val sub = subText(t, data)
            if (sub.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically) {
                if (data.members.isNotEmpty()) Dot(c.member(findMember(data.members, t.memberId)))
                Text(sub, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        Text(amountText(t), color = if (t.income) c.income else MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold)
    }
}

private fun cardText(t: Tx, data: LedgerData) = data.cards.find { it.id == t.cardId }?.let { it.name + if (t.inst > 1) " ${t.inst}개월" else "" }

private fun subText(t: Tx, data: LedgerData) = listOfNotNull(
    if (data.members.isNotEmpty()) memberLabel(data.members, t.memberId) else null,
    t.memo.replace('\n', ' ').ifBlank { null },
    cardText(t, data)?.let { "💳 $it" },
    t.tags.joinToString(" ") { "#$it" }.ifEmpty { null },
).joinToString(" · ")

// ---------- 내역 자세히 ----------
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DetailScreen(t: Tx, data: LedgerData, today: LocalDate, onBack: () -> Unit, onWeb: (String) -> Unit) {
    val c = LocalLedgerColors.current
    val uri = androidx.compose.ui.platform.LocalUriHandler.current
    Scaffold(topBar = { TopAppBar({ Text("내역") }, navigationIcon = { IconButton(onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "뒤로") } }) }) { pad ->
        Column(Modifier.padding(pad).verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Panel {
                Text("${iconOf(data.categories, t.income, t.category)} ${t.category}", fontSize = 16.sp)
                Text(amountText(t), color = if (t.income) c.income else MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.Bold, fontSize = 30.sp)
            }
            Panel {
                Field("날짜", "${t.date.take(4)}년 " + dayLabel(t.date, LocalDate.MIN) + (if (t.date == today.toString()) " (오늘)" else ""))
                t.time?.let { Field("시각", it) }
                if (data.members.isNotEmpty()) Field("누가", memberLabel(data.members, t.memberId))
                cardText(t, data)?.let { Field("카드", it) }
                if (t.tags.isNotEmpty()) Field("태그", t.tags.joinToString(" ") { "#$it" })
                if (isRepeat(data.rules, t.id)) Field("반복", "🔁 매달 반복")
                if (isShopping(t.id)) Field("출처", "🛒 장보기 결제")
                if (t.memo.isNotBlank()) Field("메모", t.memo)
                extractLinks(t.memo).forEach { link -> OutlinedButton({ runCatching { uri.openUri(link) } }) { Text("🔗 $link", maxLines = 1, overflow = TextOverflow.Ellipsis) } }
            }
            OutlinedButton({ onWeb("#list") }, Modifier.fillMaxWidth()) { Text("고치기·지우기는 웹앱에서") }
        }
    }
}

@Composable
private fun Field(label: String, value: String) = Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
    Text(label, Modifier.widthIn(min = 48.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
    SelectionContainer(Modifier.weight(1f)) { Text(value) }
}

// ---------- 더보기 ----------
@Composable
private fun MoreScreen(state: UiState.Ready, modifier: Modifier, onSignOut: () -> Unit, onWeb: (String) -> Unit) {
    var asking by rememberSaveable { mutableStateOf(false) }
    Column(modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Panel("웹앱에서 열기") {
            Text("아직 이 앱에 없는 기능이에요. 지금 쓰는 가계부로 열려요.", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
            listOf("🛒 장보기" to "#shopping", "✅ 할 일" to "#todo", "📊 리포트" to "#report", "💬 게시판" to "#board", "⚙️ 설정 (웹앱의 ☰ 메뉴)" to "").forEach { (label, path) ->
                Text(label, Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable { onWeb(path) }.padding(vertical = 12.dp))
            }
        }
        Panel("계정") {
            Text(state.email)
            OutlinedButton({ asking = true }) { Text("로그아웃") }
        }
    }
    if (asking) AlertDialog(
        { asking = false }, { TextButton({ asking = false; onSignOut() }) { Text("로그아웃") } }, dismissButton = { TextButton({ asking = false }) { Text("취소") } },
        title = { Text("로그아웃할까요?") }, text = { Text("이 앱에 저장된 가계부 사본을 지워요. 서버의 내역과 기존 앱의 로그인은 그대로예요.") },
    )
}

/** 실제 가계부와 헷갈리지 않게, 테스트 DB 에 연결된 앱의 맨 위에 늘 보임 */
@Composable
fun TestDbBar() = Text(
    "테스트 DB · 실제 가계부가 아니에요",
    Modifier.fillMaxWidth().background(Color(0xFFB8860B)).statusBarsPadding().padding(vertical = 4.dp),
    color = Color.White, fontSize = 12.sp, textAlign = androidx.compose.ui.text.style.TextAlign.Center,
)
