plugins { alias(libs.plugins.android.application) }
android {
    namespace = "kr.jinsimwoo.crew"
    compileSdk = 36
    defaultConfig {
        applicationId = "kr.jinsimwoo.crew"
        minSdk = 26
        targetSdk = 36
        versionCode = 4
        versionName = "1.3.0"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation(libs.androidx.webkit)
    testImplementation(libs.junit)
}
