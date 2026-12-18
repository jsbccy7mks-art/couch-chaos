import com.couchchaos.tv.GameServer;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;

/**
 * Runs the same GameServer as the TV app, but on a normal computer, serving the web files from disk.
 * Used for testing and for working on the game without a TV.
 *
 *   javac -d /tmp/ccdev app/src/main/java/com/couchchaos/tv/GameServer.java dev/DevMain.java
 *   java -cp /tmp/ccdev DevMain app/src/main/assets/web 8080
 */
public class DevMain {
    public static void main(String[] args) throws Exception {
        final File root = new File(args.length > 0 ? args[0] : "app/src/main/assets/web");
        int port = args.length > 1 ? Integer.parseInt(args[1]) : 8080;
        GameServer server = new GameServer(port, new GameServer.Resources() {
            public InputStream open(String path) throws IOException {
                File f = new File(root, path);
                if (!f.isFile()) throw new FileNotFoundException(path);
                return new FileInputStream(f);
            }
        });
        int bound = server.start();
        System.out.println("PORT " + bound + " ip " + GameServer.findLanIp());
        System.out.flush();
        Thread.currentThread().join();
    }
}
