import java.io.File
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.google.devtools.ksp")
}

val keystorePropsFile = rootProject.file("keystore.properties")
val keystoreProps = Properties().apply {
    if (keystorePropsFile.exists()) {
        keystorePropsFile.inputStream().use { load(it) }
    }
}

fun resolveSigningValue(envKey: String, propKey: String): String? {
    return System.getenv(envKey)?.takeIf { it.isNotBlank() }
        ?: keystoreProps.getProperty(propKey)?.takeIf { it.isNotBlank() }
}

val releaseKeystorePath = resolveSigningValue("MNEMOSYNE_KEYSTORE_PATH", "storeFile")
val releaseKeystorePassword = resolveSigningValue("MNEMOSYNE_KEYSTORE_PASSWORD", "storePassword")
val releaseKeyAlias = resolveSigningValue("MNEMOSYNE_KEY_ALIAS", "keyAlias")
val releaseKeyPassword = resolveSigningValue("MNEMOSYNE_KEY_PASSWORD", "keyPassword")
val hasReleaseSigning = !releaseKeystorePath.isNullOrBlank() &&
    !releaseKeystorePassword.isNullOrBlank() &&
    !releaseKeyAlias.isNullOrBlank() &&
    !releaseKeyPassword.isNullOrBlank() &&
    File(releaseKeystorePath).let { it.exists() || rootProject.file(releaseKeystorePath).exists() }

android {
    namespace = "com.braincastle.launcher"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.mnemosyne.braincastle"
        minSdk = 29
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        // Served over HTTPS secure origin via WebViewAssetLoader (src/main/assets/www/index.html)
        buildConfigField(
            "String",
            "BRAIN_CASTLE_WEB_URL",
            "\"https://appassets.androidplatform.net/assets/www/index.html\""
        )
        buildConfigField(
            "String",
            "AI_PROXY_BASE_URL",
            "\"https://your-mnemosyne-server.example.com\""
        )
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                val candidate = File(releaseKeystorePath!!)
                storeFile = if (candidate.isAbsolute) candidate else rootProject.file(releaseKeystorePath)
                storePassword = releaseKeystorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        buildConfig = true
        viewBinding = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    val roomVersion = "2.6.1"
    val workVersion = "2.9.1"

    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.activity:activity-ktx:1.9.2")
    implementation("androidx.documentfile:documentfile:1.0.1")
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.5")

    // Local-first Room SQLite persistence
    implementation("androidx.room:room-runtime:$roomVersion")
    implementation("androidx.room:room-ktx:$roomVersion")
    ksp("androidx.room:room-compiler:$roomVersion")

    // Reliable background upload/processing queue on Wi-Fi recovery & reboot
    implementation("androidx.work:work-runtime-ktx:$workVersion")

    // Coroutines & HTTP client for pluggable AI provider
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")

    // Unit tests
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.8.1")
}
