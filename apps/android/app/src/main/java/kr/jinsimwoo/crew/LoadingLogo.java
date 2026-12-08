package kr.jinsimwoo.crew;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Shader;
import android.widget.ImageView;

/** The opening screen uses the same transparent wordmark and single diagonal sweep as the web app. */
final class LoadingLogo extends ImageView {
    private final Paint light = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Matrix offset = new Matrix();
    private final ValueAnimator sweep = ValueAnimator.ofFloat(-0.46f, 1.44f);

    LoadingLogo(Context context) {
        super(context);
        setImageResource(R.drawable.app_logo);
        setScaleType(ScaleType.FIT_CENTER);
        setContentDescription("진심우 로딩 중");
        light.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_ATOP));
        sweep.setDuration(1500);
        sweep.setRepeatCount(ValueAnimator.INFINITE);
        sweep.addUpdateListener(animation -> invalidate());
    }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        super.onSizeChanged(width, height, oldWidth, oldHeight);
        if (width > 0) light.setShader(new LinearGradient(0, 0, width * 0.18f, width * 0.095f,
                new int[]{0x00b5b5b5, 0xffb5b5b5, 0x00b5b5b5}, null, Shader.TileMode.CLAMP));
    }

    @Override protected void onDraw(Canvas canvas) {
        if (!sweep.isRunning() || light.getShader() == null) {
            super.onDraw(canvas);
            return;
        }
        int layer = canvas.saveLayer(0, 0, getWidth(), getHeight(), null);
        super.onDraw(canvas);
        offset.setTranslate((float) sweep.getAnimatedValue() * getWidth(), getHeight() * 0.5f);
        light.getShader().setLocalMatrix(offset);
        canvas.drawRect(0, 0, getWidth(), getHeight(), light);
        canvas.restoreToCount(layer);
    }

    @Override protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        if (ValueAnimator.areAnimatorsEnabled()) sweep.start();
    }

    @Override protected void onDetachedFromWindow() {
        sweep.cancel();
        super.onDetachedFromWindow();
    }
}
