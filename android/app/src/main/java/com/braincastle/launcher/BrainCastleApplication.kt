package com.braincastle.launcher

import android.app.Application
import com.braincastle.launcher.worker.ProcessingWorker

class BrainCastleApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        // Re-enqueue any unfinished audio extraction jobs safely on app launch
        ProcessingWorker.enqueue(this)
    }
}
