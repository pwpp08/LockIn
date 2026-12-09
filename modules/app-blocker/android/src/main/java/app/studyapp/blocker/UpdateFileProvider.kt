package app.studyapp.blocker

import androidx.core.content.FileProvider

/** Shares a downloaded update APK with the system installer (its own class, so it can't clash with other providers). */
class UpdateFileProvider : FileProvider()
