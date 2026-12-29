package app.moneyc.ledger.kt

import android.app.Application
import app.moneyc.ledger.kt.data.FileSnapshotStore
import app.moneyc.ledger.kt.data.KeystoreSessionStore
import app.moneyc.ledger.kt.data.LedgerRepository
import app.moneyc.ledger.kt.data.SupabaseBackend

class LedgerApp : Application() {
    val repository by lazy {
        LedgerRepository(
            SupabaseBackend(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_ANON_KEY),
            KeystoreSessionStore(this),
            FileSnapshotStore(filesDir),
        )
    }
}
