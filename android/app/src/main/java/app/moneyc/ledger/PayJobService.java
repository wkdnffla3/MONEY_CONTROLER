package app.moneyc.ledger;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** 인터넷이 다시 연결되면 보관해 둔 결제 알림 글을 서버로 보냄 (AutoSaver.schedule) */
public class PayJobService extends JobService {
    @Override
    public boolean onStartJob(JobParameters params) {
        AutoSaver.run(() -> {
            boolean done = AutoSaver.flush(getApplicationContext());
            jobFinished(params, !done); // 아직 못 보냈으면 잠시 뒤 다시
        });
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return AutoSaver.queued(getApplicationContext()) > 0;
    }
}
