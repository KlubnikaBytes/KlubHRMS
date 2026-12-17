using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Threading;
using sbxpc;

namespace Z900Bridge
{
    internal class UserRecord
    {
        public string DeviceUserId;
        public string Name;
        public int Privilege;
        public int Enabled;
    }

    internal class LogRecord
    {
        public string DeviceUserId;
        public string Timestamp;
        public string VerificationMethod;
        public string PunchType;
        public int VerifyModeRaw;
        public int PhotoId;
    }

    internal class Program
    {
        static string JsonEscape(string s)
        {
            if (s == null) return "null";
            var sb = new StringBuilder(s.Length + 4);
            sb.Append('"');
            foreach (char c in s)
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\b': sb.Append("\\b"); break;
                    case '\f': sb.Append("\\f"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < ' ')
                            sb.AppendFormat("\\u{0:X4}", (int)c);
                        else
                            sb.Append(c);
                        break;
                }
            }
            sb.Append('"');
            return sb.ToString();
        }

        static string MapVerificationMethod(int vmode)
        {
            int vm = vmode & 0xFF;
            switch (vm)
            {
                case 1:
                case 51:
                case 101:
                case 151:
                    return "Fingerprint";
                case 2:
                case 52:
                case 102:
                case 152:
                    return "Password";
                case 3:
                case 53:
                case 103:
                case 153:
                    return "RFID";
                case 30:
                case 31:
                case 32:
                case 33:
                case 34:
                    return "Face";
                default:
                    return "Unknown";
            }
        }

        static string MapPunchType(int vmode)
        {
            int status = (vmode >> 8) & 0xFF;
            switch (status)
            {
                case 1: return "OUT";
                case 2: return "IN";
                case 3: return "OUT";
                case 4: return "BREAK_IN";
                case 5: return "BREAK_OUT";
                default: return null;
            }
        }

        static bool ConnectWithRetry(int machineNo, string ip, int port, int password)
        {
            for (int attempt = 1; attempt <= 3; attempt++)
            {
                if (SBXPCDLL.ConnectTcpip(machineNo, ip, port, password))
                    return true;
                Thread.Sleep(500);
            }
            return false;
        }

        static string FormatLogsJsonArray(List<LogRecord> logs)
        {
            var sb = new StringBuilder(logs.Count * 128 + 16);
            sb.Append('[');
            for (int i = 0; i < logs.Count; i++)
            {
                var l = logs[i];
                sb.AppendFormat(
                    "{{\"deviceUserId\":{0},\"timestamp\":{1},\"verificationMethod\":{2},\"punchType\":{3},\"verifyModeRaw\":{4},\"photoId\":{5}}}{6}",
                    JsonEscape(l.DeviceUserId),
                    JsonEscape(l.Timestamp),
                    JsonEscape(l.VerificationMethod),
                    JsonEscape(l.PunchType),
                    l.VerifyModeRaw,
                    l.PhotoId,
                    i < logs.Count - 1 ? "," : ""
                );
            }
            sb.Append(']');
            return sb.ToString();
        }

        static bool TryGetLogPos(int machineNo, out int startPos, out int endPos)
        {
            startPos = 0;
            endPos = 0;
            string xml = null;
            SBXPCDLL.XML_AddString(ref xml, "REQUEST", "GetGLogPosInfo");
            SBXPCDLL.XML_AddString(ref xml, "MSGTYPE", "request");
            SBXPCDLL.XML_AddLong(ref xml, "MachineID", machineNo);
            if (!SBXPCDLL.GeneralOperationXML(machineNo, ref xml))
                return false;

            int logCount = SBXPCDLL.XML_ParseInt(ref xml, "LogCount");
            int sPos = SBXPCDLL.XML_ParseInt(ref xml, "StartPos");
            if (logCount < 0 || sPos < 0) return false;
            startPos = sPos;
            endPos = sPos + logCount;
            return true;
        }

        static int RunWatch(string ip, int port, int machineNo, int password, int intervalMs)
        {
            Console.OutputEncoding = Encoding.UTF8;
            bool connected = false;
            int lastEndPos = -1;
            string serialNumber = "";
            string productCode = "";

            while (true)
            {
                try
                {
                    if (!connected)
                    {
                        connected = ConnectWithRetry(machineNo, ip, port, password);
                        if (!connected)
                        {
                            Console.WriteLine(string.Format("{{\"type\":\"status\",\"connected\":false,\"ipAddress\":{0}}}", JsonEscape(ip)));
                            Console.Out.Flush();
                            Thread.Sleep(Math.Max(2000, intervalMs));
                            continue;
                        }

                        SBXPCDLL.GetSerialNumber(machineNo, out serialNumber);
                        SBXPCDLL.GetProductCode(machineNo, out productCode);
                        serialNumber = (serialNumber ?? "").Trim();
                        productCode = (productCode ?? "").Trim();

                        int sPos, ePos;
                        if (TryGetLogPos(machineNo, out sPos, out ePos))
                        {
                            if (lastEndPos < 0)
                            {
                                // Look back 10 records on first watch attach so punches made during startup aren't missed
                                lastEndPos = Math.Max(sPos, ePos - 10);
                            }
                        }

                        Console.WriteLine(string.Format(
                            "{{\"type\":\"ready\",\"connected\":true,\"serialNumber\":{0},\"productCode\":{1},\"lastEndPos\":{2}}}",
                            JsonEscape(serialNumber),
                            JsonEscape(productCode),
                            lastEndPos
                        ));
                        Console.Out.Flush();
                    }

                    uint liveCount = 0;
                    if (!SBXPCDLL.GetDeviceStatus(machineNo, 6, out liveCount))
                    {
                        SBXPCDLL.Disconnect(machineNo);
                        connected = false;
                        Thread.Sleep(1000);
                        continue;
                    }

                    int sPosNow, ePosNow;
                    if (lastEndPos < 0)
                    {
                        if (TryGetLogPos(machineNo, out sPosNow, out ePosNow))
                            lastEndPos = Math.Max(sPosNow, ePosNow - 10);
                    }
                    else if ((int)liveCount > lastEndPos || (int)liveCount < lastEndPos)
                    {
                        if (TryGetLogPos(machineNo, out sPosNow, out ePosNow))
                        {
                            if (ePosNow < lastEndPos)
                            {
                                // Logs were cleared or wrapped on device
                                lastEndPos = sPosNow;
                            }

                            if (ePosNow > lastEndPos)
                            {
                                int fetchStart = Math.Max(sPosNow, lastEndPos);
                                if (SBXPCDLL.ReadGLogWithPos(machineNo, fetchStart, ePosNow))
                                {
                                    var newLogs = new List<LogRecord>();
                                    int tmno, eno, emno, vmode, yr, mon, day, hr, min, sec;
                                    while (SBXPCDLL.GetGeneralLogData(machineNo, out tmno, out eno, out emno, out vmode, out yr, out mon, out day, out hr, out min, out sec))
                                    {
                                        if (yr < 2020 || yr > DateTime.UtcNow.Year + 1 || mon < 1 || mon > 12 || day < 1 || day > 31) continue;
                                        newLogs.Add(new LogRecord
                                        {
                                            DeviceUserId = eno.ToString(CultureInfo.InvariantCulture),
                                            Timestamp = string.Format(CultureInfo.InvariantCulture, "{0:D4}-{1:D2}-{2:D2} {3:D2}:{4:D2}:{5:D2}", yr, mon, day, hr, min, sec),
                                            VerificationMethod = MapVerificationMethod(vmode),
                                            PunchType = MapPunchType(vmode),
                                            VerifyModeRaw = vmode,
                                            PhotoId = tmno
                                        });
                                    }

                                    lastEndPos = ePosNow;

                                    if (newLogs.Count > 0)
                                    {
                                        Console.WriteLine(string.Format(
                                            "{{\"type\":\"punches\",\"serialNumber\":{0},\"endPos\":{1},\"logs\":{2}}}",
                                            JsonEscape(serialNumber),
                                            ePosNow,
                                            FormatLogsJsonArray(newLogs)
                                        ));
                                        Console.Out.Flush();
                                    }
                                }
                            }
                        }
                    }
                }
                catch (Exception ex)
                {
                    Console.Error.WriteLine("Watch loop error: " + ex.Message);
                    try { SBXPCDLL.Disconnect(machineNo); } catch { }
                    connected = false;
                }

                Thread.Sleep(intervalMs);
            }
        }

        static int Main(string[] args)
        {
            string ip = "192.168.1.2";
            int port = 5005;
            int machineNo = 1;
            int password = 0;
            bool skipUsers = false;
            bool skipLogs = false;
            bool watch = false;
            int intervalMs = 1500;

            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                if (a == "--ip" && i + 1 < args.Length) ip = args[++i];
                else if (a == "--port" && i + 1 < args.Length) port = int.Parse(args[++i], CultureInfo.InvariantCulture);
                else if (a == "--machine" && i + 1 < args.Length) machineNo = int.Parse(args[++i], CultureInfo.InvariantCulture);
                else if (a == "--password" && i + 1 < args.Length) password = int.Parse(args[++i], CultureInfo.InvariantCulture);
                else if (a == "--interval-ms" && i + 1 < args.Length) intervalMs = Math.Max(500, int.Parse(args[++i], CultureInfo.InvariantCulture));
                else if (a == "--skip-users") skipUsers = true;
                else if (a == "--skip-logs") skipLogs = true;
                else if (a == "--watch") watch = true;
            }

            SBXPCDLL.DotNET();
            SBXPCDLL._DisableTranseiveCallback();

            if (watch)
            {
                return RunWatch(ip, port, machineNo, password, intervalMs);
            }

            bool connected = ConnectWithRetry(machineNo, ip, port, password);
            if (!connected)
            {
                int err = 0;
                SBXPCDLL.GetLastError(machineNo, out err);
                Console.Error.WriteLine(string.Format("Failed to connect to Z900 at {0}:{1} (machineNo={2}, errorCode={3})", ip, port, machineNo, err));
                return 2;
            }

            string serialNumber = "";
            string productCode = "";
            var users = new List<UserRecord>();
            var logs = new List<LogRecord>();

            try
            {
                SBXPCDLL.EnableDevice(machineNo, 0);

                SBXPCDLL.GetSerialNumber(machineNo, out serialNumber);
                SBXPCDLL.GetProductCode(machineNo, out productCode);

                if (!skipUsers && SBXPCDLL.ReadAllUserID(machineNo))
                {
                    var seen = new HashSet<int>();
                    int eno, emno, bno, priv, enabled;
                    while (SBXPCDLL.GetAllUserID(machineNo, out eno, out emno, out bno, out priv, out enabled))
                    {
                        if (!seen.Add(eno)) continue;
                        string uname = "";
                        SBXPCDLL.GetUserName1(machineNo, eno, out uname);
                        users.Add(new UserRecord
                        {
                            DeviceUserId = eno.ToString(CultureInfo.InvariantCulture),
                            Name = (uname ?? "").Trim(),
                            Privilege = priv,
                            Enabled = enabled
                        });
                    }
                }

                if (!skipLogs && SBXPCDLL.ReadAllGLogData(machineNo))
                {
                    int tmno, eno, emno, vmode, yr, mon, day, hr, min, sec;
                    while (SBXPCDLL.GetAllGLogData(machineNo, out tmno, out eno, out emno, out vmode, out yr, out mon, out day, out hr, out min, out sec))
                    {
                        if (yr < 2020 || yr > DateTime.UtcNow.Year + 1 || mon < 1 || mon > 12 || day < 1 || day > 31) continue;
                        logs.Add(new LogRecord
                        {
                            DeviceUserId = eno.ToString(CultureInfo.InvariantCulture),
                            Timestamp = string.Format(CultureInfo.InvariantCulture, "{0:D4}-{1:D2}-{2:D2} {3:D2}:{4:D2}:{5:D2}", yr, mon, day, hr, min, sec),
                            VerificationMethod = MapVerificationMethod(vmode),
                            PunchType = MapPunchType(vmode),
                            VerifyModeRaw = vmode,
                            PhotoId = tmno
                        });
                    }
                }
            }
            finally
            {
                SBXPCDLL.EnableDevice(machineNo, 1);
                SBXPCDLL.Disconnect(machineNo);
            }

            var outSb = new StringBuilder(logs.Count * 128 + 512);
            outSb.Append("{\n");
            outSb.AppendFormat("  \"ipAddress\": {0},\n", JsonEscape(ip));
            outSb.AppendFormat("  \"port\": {0},\n", port);
            outSb.AppendFormat("  \"machineNumber\": {0},\n", machineNo);
            outSb.AppendFormat("  \"serialNumber\": {0},\n", JsonEscape((serialNumber ?? "").Trim()));
            outSb.AppendFormat("  \"productCode\": {0},\n", JsonEscape((productCode ?? "").Trim()));
            outSb.Append("  \"users\": [\n");
            for (int i = 0; i < users.Count; i++)
            {
                var u = users[i];
                outSb.AppendFormat(
                    "    {{ \"deviceUserId\": {0}, \"name\": {1}, \"privilege\": {2}, \"enabled\": {3} }}{4}\n",
                    JsonEscape(u.DeviceUserId),
                    JsonEscape(u.Name),
                    u.Privilege,
                    u.Enabled,
                    i < users.Count - 1 ? "," : ""
                );
            }
            outSb.Append("  ],\n");
            outSb.AppendFormat("  \"logs\": {0}\n", FormatLogsJsonArray(logs));
            outSb.Append("}\n");

            Console.OutputEncoding = Encoding.UTF8;
            Console.Write(outSb.ToString());
            return 0;
        }
    }
}
