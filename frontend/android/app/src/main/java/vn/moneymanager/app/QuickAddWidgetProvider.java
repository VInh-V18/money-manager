package vn.moneymanager.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

/**
 * Widget man hinh chinh: 2 nut mo thang man nhap giao dich.
 * Bam -> MainActivity voi deep link moneymanager://quick-add[?voice=1];
 * phia web (src/lib/native.ts) nhan qua @capacitor/app "appUrlOpen".
 */
public class QuickAddWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] widgetIds) {
        // Gan hanh dong bam cho 2 nut tren moi widget dang dat ngoai man hinh chinh
        for (int widgetId : widgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_quick_add);
            views.setOnClickPendingIntent(R.id.widget_add, openDeepLink(context, "moneymanager://quick-add", 1));
            views.setOnClickPendingIntent(R.id.widget_voice, openDeepLink(context, "moneymanager://quick-add?voice=1", 2));
            manager.updateAppWidget(widgetId, views);
        }
    }

    /** Intent mo MainActivity kem deep link; requestCode khac nhau de 2 nut khong dung chung 1 PendingIntent */
    private static PendingIntent openDeepLink(Context context, String uri, int requestCode) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(uri), context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        // Android 12+ bat buoc khai bao FLAG_IMMUTABLE / MUTABLE
        return PendingIntent.getActivity(context, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
