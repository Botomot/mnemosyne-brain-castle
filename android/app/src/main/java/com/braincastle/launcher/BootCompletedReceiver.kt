package com.braincastle.launcher

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.braincastle.launcher.worker.ProcessingWorker

/**
 * Handles BOOT_COMPLETED / LOCKED_BOOT_COMPLETED so unfinished offline audio
 * processing jobs are automatically scheduled when the phone reboots.
 * Recording itself remains strictly user-consented (never starts silently on boot).
 */
class BootCompletedReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (
            intent.action == Intent.ACTION_BOOT_COMPLETED ||
            intent.action == Intent.ACTION_LOCKED_BOOT_COMPLETED
        ) {
            ProcessingWorker.enqueue(context.applicationContext)
        }
    }
}
